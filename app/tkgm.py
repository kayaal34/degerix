"""
TKGM Parsel Sorgu (MEGSİS) istemcisi.

parselsorgu.tkgm.gov.tr'nin kullandığı herkese açık uç noktalar:

    /idariYapi/ilListe                     81 il
    /idariYapi/ilceListe/{il_id}           ilçeler (sınır poligonlarıyla)
    /idariYapi/mahalleListe/{ilce_id}      mahalleler
    /parsel/{enlem}/{boylam}/              koordinattaki parsel
    /parsel/{mahalle_id}/{ada}/{parsel}    ada/parsel numarasıyla parsel

Resmî olarak belgelenmiş bir API değildir: biçim değişebilir ve yoğun kullanımda
istek sınırına takılabilir. Bu yüzden idari listeler bir gün, parseller bir saat
bellekte tutulur.
"""

import math
import time
from collections.abc import Callable
from typing import Any

import httpx

from .errors import NotFound, UpstreamError

BASE_URL = "https://cbsapi.tkgm.gov.tr/megsiswebapi.v3/api"
HEADERS = {
    "User-Agent": "Degerix/4.0 (arsa degerleme portfolyo projesi)",
    "Referer": "https://parselsorgu.tkgm.gov.tr/",
}
ADMIN_TTL_S = 24 * 3600
PARCEL_TTL_S = 3600
MAX_CACHE_ENTRIES = 1000

_client: httpx.AsyncClient | None = None
_cache: dict[str, tuple[float, Any]] = {}


def _get_client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(base_url=BASE_URL, headers=HEADERS, timeout=15)
    return _client


async def close() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None


def clear_cache() -> None:
    _cache.clear()


async def _fetch(path: str) -> Any:
    try:
        response = await _get_client().get(path)
    except httpx.HTTPError as exc:
        raise UpstreamError("TKGM parsel servisine ulaşılamadı. Biraz sonra tekrar deneyin.") from exc
    if response.status_code == 404:
        raise NotFound("TKGM'de bu kayıt bulunamadı.")
    if response.status_code != 200:
        raise UpstreamError(f"TKGM parsel servisi hata döndürdü ({response.status_code}).")
    try:
        return response.json()
    except ValueError as exc:
        raise UpstreamError("TKGM parsel servisinden geçersiz yanıt alındı.") from exc


async def _cached(path: str, ttl_s: float, *, validate: Callable[[Any], Any] | None = None) -> Any:
    now = time.monotonic()
    hit = _cache.get(path)
    if hit is not None and hit[0] > now:
        return hit[1]
    data = await _fetch(path)
    if validate is not None:
        data = validate(data)
    if len(_cache) >= MAX_CACHE_ENTRIES:
        _cache.clear()
    _cache[path] = (now + ttl_s, data)
    return data


def _features(data: Any) -> list[dict[str, Any]]:
    if isinstance(data, dict) and isinstance(data.get("features"), list):
        return data["features"]
    raise UpstreamError("TKGM servisinden beklenmeyen biçimde yanıt alındı.")


def _places(data: Any) -> list[dict[str, Any]]:
    places = []
    for feature in _features(data):
        props = feature.get("properties") or {}
        if "id" in props and props.get("text"):
            places.append({"id": props["id"], "name": props["text"]})
    return places


def _name_by_id(places: list[dict[str, Any]], place_id: Any) -> str | None:
    return next((place["name"] for place in places if place["id"] == place_id), None)


async def boundaries(level: str, parent_id: int) -> dict[str, Any]:
    endpoint = {"districts": "ilceListe", "neighborhoods": "mahalleListe"}[level]
    data = await _cached(f"/idariYapi/{endpoint}/{parent_id}", ADMIN_TTL_S)
    return {"type": "FeatureCollection", "features": _features(data)}


async def list_provinces() -> list[dict[str, Any]]:
    return _places(await _cached("/idariYapi/ilListe", ADMIN_TTL_S))


async def list_districts(province_id: int) -> list[dict[str, Any]]:
    return _places(await _cached(f"/idariYapi/ilceListe/{province_id}", ADMIN_TTL_S))


async def list_neighborhoods(district_id: int) -> list[dict[str, Any]]:
    return _places(await _cached(f"/idariYapi/mahalleListe/{district_id}", ADMIN_TTL_S))


def _valid_position(position: Any) -> bool:
    if not isinstance(position, list) or len(position) < 2:
        return False
    if not all(type(value) is int or (type(value) is float and math.isfinite(value)) for value in position):
        return False
    lng, lat = position[:2]
    return -180 <= lng <= 180 and -90 <= lat <= 90


def _valid_polygon(polygon: Any) -> bool:
    return isinstance(polygon, list) and bool(polygon) and all(
        isinstance(ring, list)
        and len(ring) >= 3
        and all(_valid_position(position) for position in ring)
        and len({(position[0], position[1]) for position in ring}) >= 3
        for ring in polygon
    )


def _parcel_feature(data: Any) -> dict[str, Any]:
    if not isinstance(data, dict) or not isinstance(data.get("properties"), dict):
        raise UpstreamError("TKGM parsel servisinden geçersiz kayıt alındı.")

    geometry = data.get("geometry")
    if isinstance(geometry, dict):
        coordinates = geometry.get("coordinates")
        if geometry.get("type") == "Polygon" and _valid_polygon(coordinates):
            return data
        if (
            geometry.get("type") == "MultiPolygon"
            and isinstance(coordinates, list)
            and coordinates
            and all(_valid_polygon(polygon) for polygon in coordinates)
        ):
            return data
    raise UpstreamError("TKGM parsel servisinden geçersiz parsel geometrisi alındı.")


async def parcel_at(lat: float, lng: float) -> dict[str, Any]:
    try:
        return await _cached(f"/parsel/{lat:.6f}/{lng:.6f}/", PARCEL_TTL_S, validate=_parcel_feature)
    except NotFound as exc:
        raise NotFound("Bu noktada kayıtlı parsel yok.") from exc


async def parcel_by_number(neighborhood_id: int, ada: str, parsel: str) -> dict[str, Any]:
    try:
        return await _cached(f"/parsel/{neighborhood_id}/{ada}/{parsel}", PARCEL_TTL_S, validate=_parcel_feature)
    except NotFound as exc:
        raise NotFound(f"{ada} ada {parsel} parsel bu mahallede bulunamadı.") from exc


async def official_names(props: dict[str, Any]) -> tuple[str, str, str | None]:
    """Parsel yanıtındaki il/ilçe/mahalle adlarını idari listelerdeki yazımla değiştirir.

    Parsel uç noktası "Gölbaşi" gibi bozuk yazımlar döndürebiliyor. Listelere
    ulaşılamazsa yanıttaki adlar olduğu gibi kullanılır.
    """
    province = props.get("ilAd") or ""
    district = props.get("ilceAd") or ""
    neighborhood = props.get("mahalleAd") or None
    province_id, district_id = props.get("ilId"), props.get("ilceId")

    try:
        province = _name_by_id(await list_provinces(), province_id) or province
        if province_id is not None:
            district = _name_by_id(await list_districts(province_id), district_id) or district
        if district_id is not None:
            neighborhood = _name_by_id(await list_neighborhoods(district_id), props.get("mahalleId")) or neighborhood
    except (NotFound, UpstreamError):
        pass

    return province, district, neighborhood


def parse_area(value: Any) -> float | None:
    """TKGM alanı "45,911.00" ya da "45.911,00" biçiminde döndürebiliyor; ikisini de çözer."""
    if value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        return float(value) if value > 0 else None

    text = str(value).strip().replace(" ", "")
    if "," in text and "." in text:
        if text.rfind(",") > text.rfind("."):  # 45.911,00
            text = text.replace(".", "").replace(",", ".")
        else:  # 45,911.00
            text = text.replace(",", "")
    else:
        separator = "," if "," in text else "." if "." in text else None
        if separator:
            tail = text.rsplit(separator, 1)[1]
            is_thousands = text.count(separator) > 1 or len(tail) == 3
            text = text.replace(separator, "" if is_thousands else ".")

    try:
        area = float(text)
    except ValueError:
        return None
    return area if area > 0 else None
