"""
Üyelik ve sorgu hakkı: Supabase oturumunu doğrular, kotayı sunucuda tüketir.

İki kural bu dosyanın biçimini belirliyor:

1. **Kota istemciye sorulmaz.** Tarayıcı "hakkım var" diyemez; hak
   `degerix_sorgu_ac` fonksiyonuyla veritabanında atomik olarak açılır.
   Değerleme ancak o izin döndüyse hesaplanır.
2. Hesap okumaları kullanıcının jetonuna bağlıdır. Kota yazma işlevlerini
   yalnızca FastAPI, doğruladığı kullanıcı kimliği ve sınırlı veritabanı rolüyle çağırır.

Supabase tanımlı değilse uygulama **açık modda** çalışır: oturum aranmaz, kota
uygulanmaz. Portfolyo kurulumunun ve testlerin bugünkü hâli budur.
"""

import asyncio
import base64
import json
import logging
import os
from dataclasses import dataclass
from typing import Any

import httpx
import psycopg

from .errors import UpstreamError

TIMEOUT_S = 8.0
USER_PATH = "/auth/v1/user"
RPC_PATH = "/rest/v1/rpc/"
logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class User:
    id: str
    phone: str | None
    email: str | None
    token: str


@dataclass(frozen=True)
class Grant:
    """Açılmış sorgu hakkı: değerleme bittiğinde sonucu buraya yazılır."""

    query_id: int | None
    source: str
    status: dict[str, Any]


def _url() -> str | None:
    return (os.getenv("SUPABASE_URL") or "").strip().rstrip("/") or None


def _anon_key() -> str | None:
    key = (os.getenv("SUPABASE_ANON_KEY") or "").strip()
    if key.startswith("sb_publishable_"):
        return key
    try:
        _, payload, _ = key.split(".")
        claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
    except (TypeError, ValueError):
        return None
    return key if isinstance(claims, dict) and claims.get("role") == "anon" else None


def _quota_dsn() -> str | None:
    return (os.getenv("SUPABASE_QUOTA_DSN") or "").strip() or None


def configured() -> bool:
    """Üyelik için API adresi, açık anahtar ve kota bağlantısı gerekir."""
    return bool(_url() and _anon_key() and _quota_dsn())


def public_config() -> dict[str, str]:
    """Ön yüzün giriş akışı için gereken, herkese açık iki değer."""
    return {"supabase_url": _url() or "", "supabase_anon_key": _anon_key() or ""}


def bearer(header: str | None) -> str | None:
    if not header:
        return None
    scheme, _, token = header.partition(" ")
    return token.strip() if scheme.lower() == "bearer" and token.strip() else None


async def current_user(token: str | None) -> User | None:
    """Jetonu Supabase'e doğrulatır. Yerel çözmek yerine sormak bilinçli:
    proje anahtarı döndüğünde ya da imza algoritması değiştiğinde sessizce
    yanlış kullanıcıya hizmet etme riski kalmıyor."""
    if not token or not configured():
        return None
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT_S) as client:
            response = await client.get(
                f"{_url()}{USER_PATH}",
                headers={"apikey": _anon_key(), "Authorization": f"Bearer {token}"})
    except httpx.HTTPError as hata:
        raise UpstreamError("Üyelik servisine ulaşılamadı.") from hata
    if response.status_code in (401, 403):
        return None
    if response.status_code >= 400:
        raise UpstreamError("Üyelik servisi beklenmedik yanıt verdi.")
    data = response.json()
    return User(id=data["id"], phone=data.get("phone") or None,
                email=data.get("email") or None, token=token)


async def _rpc(user: User, name: str, payload: dict[str, Any]) -> Any:
    headers = {"apikey": _anon_key(), "Authorization": f"Bearer {user.token}"}
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT_S) as client:
            response = await client.post(
                f"{_url()}{RPC_PATH}{name}",
                headers=headers,
                json=payload)
    except httpx.HTTPError as hata:
        raise UpstreamError("Üyelik servisine ulaşılamadı.") from hata
    if response.status_code >= 400:
        raise UpstreamError("Sorgu hakkı okunamadı.")
    return response.json() if response.content else None


def _execute_quota(statement: str, values: tuple) -> Any:
    try:
        with psycopg.connect(
            _quota_dsn() or "", connect_timeout=int(TIMEOUT_S), prepare_threshold=None,
            sslmode="verify-full", sslrootcert="system",
        ) as connection, connection.cursor() as cursor:
            cursor.execute("set local statement_timeout = '8s'")
            cursor.execute(statement, values)
            return cursor.fetchone()[0]
    except psycopg.Error:
        raise UpstreamError("Sorgu hakkı servisine ulaşılamadı.") from None


RESERVE_QUERY = """
    select public.degerix_sorgu_ac(%s::uuid, %s::text, %s::text, %s::double precision,
                                   %s::double precision, %s::numeric, %s::text, %s::text)
"""
COMPLETE_QUERY = "select public.degerix_sorgu_sonuc(%s::uuid, %s::bigint, %s::numeric, %s::numeric)"
CANCEL_QUERY = "select public.degerix_sorgu_iptal(%s::uuid, %s::bigint)"


async def status(user: User) -> dict[str, Any]:
    return await _rpc(user, "degerix_hak_durumu", {})


async def open_query(user: User, **fields: Any) -> Grant | None:
    """Hakkı tüketip kaydı açar. Hak bittiyse None döner."""
    result = await asyncio.to_thread(_execute_quota, RESERVE_QUERY, (
        user.id, fields.get("province"), fields.get("district"), fields.get("lat"),
        fields.get("lng"), fields.get("area_m2"), fields.get("usage"), fields.get("parcel"),
    ))
    if not result or not result.get("izin"):
        return None
    return Grant(query_id=result.get("sorgu_id"), source=result.get("kaynak", "free"),
                 status=result.get("durum") or {})


async def close_query(user: User, grant: Grant, unit_price: float, total: float) -> None:
    """Sonucu kaydeder. Burada bir hata değerlemeyi düşürmemeli: kullanıcı
    rakamını aldı, kayıt tutmak bizim işimiz."""
    if grant.query_id is None:
        return
    await _settle_query(COMPLETE_QUERY, (user.id, grant.query_id, unit_price, total))


async def my_data(user: User) -> dict[str, Any]:
    """KVKK 11. madde: kullanıcının kendisi hakkında tutulan verinin tamamı."""
    return await _rpc(user, "degerix_verilerim", {})


async def delete_account(user: User) -> dict[str, Any]:
    """KVKK 11. madde: silme hakkı. Geri alınamaz, zincirleme siler."""
    return await _rpc(user, "degerix_hesabimi_sil", {})


async def clear_history(user: User) -> dict[str, Any]:
    """Sorgu künyelerini temizler; ücretsiz hak sayımı bozulmaz."""
    return await _rpc(user, "degerix_gecmisimi_sil", {})


async def cancel_query(user: User, grant: Grant) -> None:
    """Değerleme tamamlanamadıysa hak yanmaz."""
    if grant.query_id is None:
        return
    await _settle_query(CANCEL_QUERY, (user.id, grant.query_id))


async def _settle_query(statement: str, values: tuple) -> None:
    # Finalizing and refunding only affect pending rows, so a lost response is safe to retry.
    for _ in range(2):
        try:
            await asyncio.to_thread(_execute_quota, statement, values)
            return
        except UpstreamError:
            continue
    logger.warning("Could not settle valuation reservation %s", values[1])
