"""
Değerix API

    uvicorn app.main:app --reload

    Arayüz  : http://localhost:8000
    Swagger : http://localhost:8000/docs
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Literal

from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException, Query, Request
from fastapi import Path as PathParam
from fastapi.responses import HTMLResponse, JSONResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator

from . import accounts, evds, market, nearby, nominatim, tapusor, tkgm, urbanity
from .data import USAGE, CornerKey, DeedKey, IrrigationKey, RoadKey, UsageKey, UtilitiesKey, ViewKey
from .errors import NotFound, UpstreamError
from .geo import centroid_and_area
from .valuation import Comparable, Estimate, RURAL_USAGES, estimate, guess_usage

ROOT_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = ROOT_DIR / "static"

# .env dosyasındaki yerel ayarlar (ör. EVDS_API_KEY). Sunucuda tanımlı değişkenler ezilmez.
load_dotenv(ROOT_DIR / ".env")

# Türkiye'yi kapsayan dikdörtgen
LAT_MIN, LAT_MAX = 35.8, 42.2
LNG_MIN, LNG_MAX = 25.6, 44.9

# Çevre ölçümü için beklenecek en uzun süre; yavaş bir dış servis değeri geciktirmesin
SURROUNDINGS_BUDGET_S = 4.0


# ─────────────────────────── Şemalar ───────────────────────────

class Place(BaseModel):
    id: int
    name: str


class Parcel(BaseModel):
    source: Literal["tkgm", "osm"] = Field(
        description="tkgm: tapu kaydı bulundu · osm: yalnızca yaklaşık adres bulundu"
    )
    parcel_lookup: Literal["not_found", "unavailable"] | None = Field(
        default=None,
        description="Yaklaşık adresin nedeni: TKGM kaydı bulunamadı veya TKGM sorgusu tamamlanamadı.",
    )
    province: str
    district: str
    neighborhood: str | None = None
    province_id: int | None = None
    district_id: int | None = None
    neighborhood_id: int | None = None
    ada: str | None = None
    parsel: str | None = None
    area_m2: float | None = None
    nitelik: str | None = None
    usage: UsageKey = Field(description="Nitelikten tahmin edilen imar durumu")
    lat: float
    lng: float
    geometry: dict[str, Any] | None = None


class SearchResult(BaseModel):
    name: str
    lat: float
    lng: float


class UsageOption(BaseModel):
    key: UsageKey
    label: str
    zoned: bool = Field(description="İmarlı mı? İmarlıysa emsal (KAKS) sorulur")


class ComparableIn(BaseModel):
    """Kullanıcının girdiği emsal. Sunucuda saklanmaz, yalnızca hesap için kullanılır."""

    price_tl: float = Field(gt=0, le=10_000_000_000, description="Emsalin toplam fiyatı (TL)")
    area_m2: float = Field(gt=0, le=10_000_000)
    kind: Literal["ilan", "satis"] = Field(default="ilan", description="ilan: istek fiyatı · satis: gerçekleşen satış")
    label: str = Field(default="", max_length=80)


class EstimateRequest(BaseModel):
    province: str = Field(min_length=2, max_length=64, description="Parselin ili; konut fiyatı buradan alınır")
    area_m2: float = Field(gt=0, le=10_000_000)
    usage: UsageKey
    lat: float | None = Field(default=None, ge=LAT_MIN, le=LAT_MAX)
    lng: float | None = Field(default=None, ge=LNG_MIN, le=LNG_MAX)
    kaks: float | None = Field(default=None, gt=0, le=10, description="Emsal (KAKS); yalnızca imarlı arsada kullanılır")
    deed: DeedKey = Field(default="bilinmiyor", description="Tapu türü")
    share_pct: float | None = Field(default=None, gt=0, le=100, description="Hisseli tapuda kullanıcının payı (%)")
    road: RoadKey = Field(default="bilinmiyor", description="Yola cephesi var mı?")
    utilities: UtilitiesKey = Field(default="bilinmiyor", description="Elektrik ve su var mı?")
    view: ViewKey = Field(default="bilinmiyor", description="Deniz ya da göl manzarası var mı?")
    corner: CornerKey = Field(default="bilinmiyor", description="Köşe parsel mi? Yalnızca imarlı arsada kullanılır")
    irrigation: IrrigationKey = Field(default="bilinmiyor", description="Sulu mu, kuru mu? Yalnızca imarsız arazide kullanılır")
    comparables: list[ComparableIn] = Field(
        default_factory=list, max_length=10,
        description="Yakındaki emsaller; hesaba ağırlıklı olarak katılır, kaydedilmez",
    )
    district: str | None = Field(default=None, max_length=64, description="Sorgu geçmişine yazılır")
    parcel: str | None = Field(default=None, max_length=64, description="Ada/parsel; sorgu geçmişine yazılır")

    @model_validator(mode="after")
    def _koordinat_cifti(self) -> "EstimateRequest":
        """Enlem ve boylam ya birlikte gelir ya hiç gelmez.

        İkisi ayrı ayrı opsiyoneldi: yalnız lat gönderen bir istek kabul
        ediliyor, konuma bağlı her şey (yerleşim sınıfı, çevre ölçümü, imar
        beklentisi) sessizce atlanıyor ve kullanıcı bunu hiç öğrenmeden
        il ortalamasından hesaplanmış bir değer alıyordu.
        """
        if (self.lat is None) != (self.lng is None):
            raise ValueError("lat ve lng birlikte gönderilmeli; yalnızca biri kabul edilmez")
        return self


# ─────────────────────────── Uygulama ───────────────────────────

@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    yield
    await tkgm.close()
    await nominatim.close()
    await evds.close()
    await tapusor.feed.close()


app = FastAPI(
    title="Değerix API",
    version="4.0.0",
    description="Haritadan ya da ada/parsel numarasıyla seçilen arsanın tahmini değerini hesaplar.",
    lifespan=lifespan,
)


@app.exception_handler(NotFound)
async def not_found_handler(_: Request, exc: NotFound) -> JSONResponse:
    return JSONResponse(status_code=404, content={"detail": str(exc)})


@app.exception_handler(UpstreamError)
async def upstream_error_handler(_: Request, exc: UpstreamError) -> JSONResponse:
    return JSONResponse(status_code=502, content={"detail": str(exc)})


@app.get("/api/health", tags=["sistem"])
async def health() -> dict[str, Any]:
    """`stats`: bölge analizi açık mı (EVDS anahtarı tanımlı mı).

    Render'ın sağlık kontrolü buraya bakıyor, bu yüzden hep 200 döner:
    üyelik kopsa bile site misafir modunda çalışmaya devam ediyor ve
    sağlık kontrolünün onu yeniden başlatmaya çalışması bir şeyi
    düzeltmez. Üyeliğin gerçekten çalıştığını `/api/health/uyelik` sınar."""
    return {"status": "ok", "version": app.version, "stats": evds.is_configured(),
            "listing_feed": tapusor.configured(), "membership": accounts.configured()}


@app.get("/api/health/uyelik", tags=["sistem"])
async def health_membership(response: Response) -> dict[str, Any]:
    """Yayın kapısı: üyelik üretime hazır mı?

    Hazır değilse 503 döner, böylece bir yayın betiği buna bakıp durabilir.
    Hiçbir şey yazmaz ve posta göndermez; ayrıntı için `accounts.readiness`.
    Yanıt yalnızca durum adı ve Türkçe açıklama taşır — adres, parola ya da
    veritabanı hata metni geçmez."""
    response.headers["Cache-Control"] = "no-store"
    durum = await accounts.readiness()
    if not durum["hazir"]:
        response.status_code = 503
    return durum


async def _tam_paya_hak(authorization: str | None) -> bool:
    """İlan bütçesinin tamamını kullanabilir mi? Üyelik kapalıyken herkes
    kullanabilir — ikinci sınıf ziyaretçi olmaz. Açıkken yalnız doğrulanmış
    oturum. Doğrulama patlarsa ziyaretçi sayılır: üyelik servisinin kesintisi
    haritadaki ilan akışını büsbütün durdurmasın."""
    if not accounts.configured():
        return True
    jeton = accounts.bearer(authorization)
    if not jeton:
        return False
    try:
        return (await accounts.current_user(jeton)) is not None
    except UpstreamError:
        return False


@app.get("/api/listings/nearby", tags=["emsaller"])
async def nearby_listings(lat: float = Query(ge=LAT_MIN, le=LAT_MAX), lng: float = Query(ge=LNG_MIN, le=LNG_MAX),
                          radius: int = Query(1000, ge=100, le=2000), days: int = Query(365, ge=1, le=365),
                          live: bool = False, page: int = Query(0, ge=0, le=75),
                          authorization: str | None = Header(default=None)):
    return await tapusor.feed.fetch(lat, lng, radius, days, live, page,
                                    tam_pay=await _tam_paya_hak(authorization))


@app.get("/api/usages", response_model=list[UsageOption], tags=["değerleme"])
async def usages() -> list[UsageOption]:
    return [
        UsageOption(key=key, label=label, zoned=key not in RURAL_USAGES)
        for key, label in USAGE.items()
    ]


# ─────────────────────────── İdari yapı ───────────────────────────

@app.get("/api/housing-prices", tags=["bölge analizi"])
async def housing_prices() -> dict[str, Any]:
    """81 ilin konut m² fiyatı, tek istekte.

    Ana sayfadaki Türkiye haritası bunu kullanıyor. İl il /api/stats çağırmak
    81 istek demekti; bu tablo zaten depoda duran tek bir anlık görüntü.
    """
    snapshot = market.snapshot()
    return {
        "kaynak": snapshot["kaynak"],
        "donem": snapshot["donem"],
        "turkiye": snapshot["turkiye"],
        "iller": snapshot["iller"],
        # Hangi iller ölçülmedi de komşularından tahmin edildi: haritada
        # ayırt edilebilsin, kullanıcı ölçülmüş veriyle tahmini karıştırmasın.
        "tahmin_edilen": snapshot.get("tahmin_edilen", []),
    }


@app.get("/api/provinces", response_model=list[Place], tags=["idari yapı"])
async def provinces() -> list[dict[str, Any]]:
    return await tkgm.list_provinces()


@app.get("/api/provinces/{province_id}/districts", response_model=list[Place], tags=["idari yapı"])
async def districts(province_id: int) -> list[dict[str, Any]]:
    return await tkgm.list_districts(province_id)


@app.get("/api/districts/{district_id}/neighborhoods", response_model=list[Place], tags=["idari yapı"])
async def neighborhoods(district_id: int) -> list[dict[str, Any]]:
    return await tkgm.list_neighborhoods(district_id)


@app.get("/api/boundaries/{level}/{parent_id}", tags=["idari yapı"])
async def boundaries(level: Literal["districts", "neighborhoods"], parent_id: int = PathParam(gt=0)) -> dict[str, Any]:
    return await tkgm.boundaries(level, parent_id)


@app.get("/api/search", response_model=list[SearchResult], tags=["idari yapı"])
async def search(q: str = Query(min_length=3, max_length=120)) -> list[dict[str, Any]]:
    return await nominatim.search(q)


# ─────────────────────────── Parsel ───────────────────────────

def _text(value: Any) -> str | None:
    return str(value) if value not in (None, "") else None


async def _parcel_from_feature(feature: dict[str, Any]) -> Parcel:
    props = feature["properties"]
    lat, lng, _ = centroid_and_area(feature["geometry"])
    province, district, neighborhood = await tkgm.official_names(props)
    return Parcel(
        source="tkgm",
        province=province,
        district=district,
        neighborhood=neighborhood,
        province_id=props.get("ilId"),
        district_id=props.get("ilceId"),
        neighborhood_id=props.get("mahalleId"),
        ada=_text(props.get("adaNo")),
        parsel=_text(props.get("parselNo")),
        area_m2=tkgm.parse_area(props.get("alan")),
        nitelik=props.get("nitelik") or None,
        usage=guess_usage(props.get("nitelik")),
        lat=round(lat, 6),
        lng=round(lng, 6),
        geometry=feature["geometry"],
    )


@app.get("/api/parcels/at", response_model=Parcel, tags=["parsel"])
async def parcel_at(
    lat: float = Query(ge=LAT_MIN, le=LAT_MAX),
    lng: float = Query(ge=LNG_MIN, le=LNG_MAX),
) -> Parcel:
    """Koordinattaki parsel. TKGM'de kayıt yoksa ya da servise ulaşılamazsa
    OpenStreetMap'ten yalnızca il/ilçe/mahalle bilgisi döner (alanı kullanıcı girer)."""
    tkgm_error: UpstreamError | None = None
    try:
        return await _parcel_from_feature(await tkgm.parcel_at(lat, lng))
    except NotFound:
        pass
    except UpstreamError as exc:
        tkgm_error = exc

    place = await nominatim.reverse(lat, lng)
    if place is None:
        if tkgm_error is not None:
            raise tkgm_error
        raise NotFound("Bu noktada parsel ya da adres bulunamadı. Kara üzerinde bir noktaya tıklayın.")
    lookup = "not_found" if tkgm_error is None else "unavailable"
    return Parcel(source="osm", parcel_lookup=lookup, usage="konut", lat=lat, lng=lng, **place)


@app.get("/api/parcels/{neighborhood_id}/{ada}/{parsel}", response_model=Parcel, tags=["parsel"])
async def parcel_by_number(
    neighborhood_id: int,
    ada: str = PathParam(pattern=r"^\d{1,7}$"),
    parsel: str = PathParam(pattern=r"^\d{1,7}$"),
) -> Parcel:
    result = await _parcel_from_feature(await tkgm.parcel_by_number(neighborhood_id, ada, parsel))
    if result.ada is None and ada == "0":
        result.ada = ada
    return result


# ─────────────────────────── Değerleme ───────────────────────────

@app.get("/api/account", tags=["üyelik"])
async def account(response: Response, authorization: str | None = Header(default=None)) -> dict[str, Any]:
    """Oturumun durumu ve kalan sorgu hakkı. Üyelik kapalıysa uygulama
    üyeliksiz çalışır ve ön yüz hiçbir kapı göstermez."""
    response.headers["Cache-Control"] = "private, no-store"
    if not accounts.configured():
        return {"uyelik": False}
    # Her ikisi de herkese açık değerlerdir; ön yüz giriş akışını bunlarla kurar.
    public = {"uyelik": True, **accounts.public_config()}
    user = await accounts.current_user(accounts.bearer(authorization))
    if user is None:
        return {**public, "oturum": False}
    return {**public, "telefon": user.phone, "eposta": user.email,
            **await accounts.status(user)}


async def _require_user(authorization: str | None) -> accounts.User:
    if not accounts.configured():
        raise HTTPException(status_code=404, detail={
            "kod": "uyelik_kapali", "mesaj": "Bu kurulumda üyelik açık değil."})
    user = await accounts.current_user(accounts.bearer(authorization))
    if user is None:
        raise HTTPException(status_code=401, detail={
            "kod": "oturum_yok", "mesaj": "Giriş yapın."})
    return user


@app.get("/api/account/data", tags=["üyelik"])
async def account_data(authorization: str | None = Header(default=None)) -> JSONResponse:
    """KVKK 11. madde — erişim ve taşınabilirlik: kullanıcının kendisi hakkında
    tutulan verinin tamamı, indirilebilir tek dosya olarak."""
    user = await _require_user(authorization)
    return JSONResponse(
        await accounts.my_data(user),
        headers={"Content-Disposition": 'attachment; filename="degerix-verilerim.json"',
                 "Cache-Control": "private, no-store"})


@app.delete("/api/account", tags=["üyelik"])
async def account_delete(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    """KVKK 11. madde — silme hakkı. Hesap ve bağlı bütün kayıtlar gider;
    geri alınamaz."""
    return await accounts.delete_account(await _require_user(authorization))


@app.delete("/api/account/history", tags=["üyelik"])
async def account_history_clear(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    """Sorgu künyelerini temizler. Kayıtlar silinmez, içleri boşaltılır: aksi
    hâlde ücretsiz hak sayımı sıfırlanır ve kota tek düğmeyle aşılır."""
    return await accounts.clear_history(await _require_user(authorization))


@app.post("/api/estimate", response_model=Estimate, tags=["değerleme"])
async def estimate_value(request: EstimateRequest,
                         authorization: str | None = Header(default=None)) -> Estimate:
    """Arsanın tahmini değeri: TCMB konut fiyatı, Bakanlık inşaat maliyeti ve
    parselin yerleşim sınıfıyla hesaplanır; her adım gerekçesiyle döner.

    Üyelik açıksa hak değerlemeden önce veritabanında tüketilir: kota istemciye
    sorulmaz. Hesap tamamlanamazsa hak geri verilir."""
    user = grant = None
    if accounts.configured():
        user = await accounts.current_user(accounts.bearer(authorization))
        if user is None:
            raise HTTPException(status_code=401, detail={
                "kod": "oturum_yok", "mesaj": "Değerleme için giriş yapın."})
        grant = await accounts.open_query(
            user, province=request.province, district=request.district,
            lat=request.lat, lng=request.lng, area_m2=request.area_m2,
            usage=request.usage, parcel=request.parcel)
        if grant is None:
            raise HTTPException(status_code=402, detail={
                "kod": "hak_bitti",
                "mesaj": "Kullanılabilir değerleme hakkınız kalmadı. Ücretli planlar henüz satışa açık değil."})

    try:
        result = await _estimate(request)
    except BaseException:
        if user is not None and grant is not None:
            await accounts.cancel_query(user, grant)
        raise

    if user is not None and grant is not None:
        await accounts.close_query(user, grant, result.unit_price, result.total)
    return result


async def _estimate(request: EstimateRequest) -> Estimate:
    housing = await market.housing_price(request.province)

    place = None
    surroundings = None
    if request.lat is not None and request.lng is not None:
        place = urbanity.describe(request.lat, request.lng)
        surroundings = await nearby.fetch_within(request.lat, request.lng, budget_s=SURROUNDINGS_BUDGET_S)

    return estimate(
        area_m2=request.area_m2,
        usage=request.usage,
        housing=housing,
        urban=place,
        surroundings=surroundings,
        kaks=request.kaks,
        deed=request.deed,
        share_pct=request.share_pct,
        road=request.road,
        utilities=request.utilities,
        view=request.view,
        corner=request.corner,
        irrigation=request.irrigation,
        comparables=[Comparable(**comparable.model_dump()) for comparable in request.comparables],
    )


# ─────────────────────────── Bölge analizi ───────────────────────────

@app.get("/api/stats/{province}", response_model=evds.ProvinceStats, tags=["bölge analizi"])
async def province_stats(province: str = PathParam(min_length=2, max_length=64)) -> evds.ProvinceStats:
    """İlin TCMB EVDS konut verileri: birim m² fiyatı, bölge konut fiyat endeksi ve satış sayısı."""
    if not evds.is_configured():
        raise HTTPException(status_code=503, detail="Bölge analizi için EVDS_API_KEY tanımlı değil.")
    return await evds.province_stats(province)


@app.middleware("http")
async def revalidate_static_files(request: Request, call_next):
    """Tarayıcı arayüz dosyalarını her açılışta doğrulasın; yeni sürümden sonra eski app.js kalmasın.

    Dosya değişmediyse ETag sayesinde 304 döner, yani yeniden indirme olmaz.
    """
    response = await call_next(request)
    if not request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-cache")
    return response


# API rotalarından sonra bağlanmalı; aksi halde "/" her isteği yakalar
# İndekslenecek sayfalar ve arama motoruna verilen tazelik ipucu.
INDEXED_PAGES: tuple[tuple[str, str, str], ...] = (
    ("", "weekly", "1.0"),
    ("harita.html", "weekly", "0.9"),
    ("abonelik.html", "monthly", "0.7"),
    ("hakkimizda.html", "monthly", "0.6"),
    ("sss.html", "monthly", "0.6"),
    ("kosullar.html", "yearly", "0.3"),
    ("kvkk.html", "yearly", "0.3"),
    ("gizlilik.html", "yearly", "0.3"),
    ("mesafeli-satis.html", "yearly", "0.3"),
    ("iptal-iade.html", "yearly", "0.3"),
    ("cerez.html", "yearly", "0.2"),
)


ROBOTS = """# Değerix
User-agent: *
Allow: /
# Kişiye özel sayfalar ve API dizine girmez
Disallow: /hesabim.html
Disallow: /api/

Sitemap: {root}/sitemap.xml
"""


def _site_root(request: Request) -> str:
    """Sitenin kendi adresi. Alan adı dosyaya yazılmaz: yanlış yazılmış bir
    sitemap adresi arama motoruna sessizce boş harita verir, üstelik proje
    hem localhost'ta hem Render'da hem de ileride kendi alan adında çalışacak."""
    return str(request.base_url).rstrip("/")


@app.get("/robots.txt", include_in_schema=False)
async def robots(request: Request) -> PlainTextResponse:
    return PlainTextResponse(ROBOTS.format(root=_site_root(request)))


@app.get("/sitemap.xml", include_in_schema=False)
async def sitemap(request: Request) -> Response:
    root = _site_root(request)
    satirlar = "".join(
        f"<url><loc>{root}/{yol}</loc><changefreq>{siklik}</changefreq>"
        f"<priority>{oncelik}</priority></url>"
        for yol, siklik, oncelik in INDEXED_PAGES
        if yol == "" or (STATIC_DIR / yol).exists())   # yazılmamış sayfa haritaya girmez
    return Response(
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
        f"{satirlar}</urlset>",
        media_type="application/xml")


@app.exception_handler(404)
async def not_found_page(request: Request, exc: Exception) -> Response:
    """Olmayan bir sayfa istendiğinde JSON değil, sitenin kendi 404 sayfası."""
    if request.url.path.startswith("/api/"):
        if isinstance(exc, HTTPException):
            return JSONResponse({"detail": exc.detail}, status_code=404, headers=exc.headers)
        return JSONResponse({"detail": "Bulunamadı."}, status_code=404)
    sayfa = STATIC_DIR / "404.html"
    if sayfa.exists():
        return HTMLResponse(sayfa.read_text(encoding="utf-8"), status_code=404)
    return PlainTextResponse("Sayfa bulunamadı.", status_code=404)


app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
