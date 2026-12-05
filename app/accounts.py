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
from urllib.parse import unquote, urlsplit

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


# ─────────────── Tek veritabanı: iki bağlantı, aynı proje ───────────────
#
# Üyelik aynı veritabanına iki ayrı yoldan bağlanıyor: oturum doğrulaması
# SUPABASE_URL üzerinden HTTP ile, kota yazımı SUPABASE_QUOTA_DSN üzerinden
# PostgreSQL ile. İkisi farklı projeyi gösterirse hiçbir yerde hata çıkmaz:
# kullanıcı A projesinde doğrulanır, sorgu hakkı B projesinde açılır. B'de o
# kullanıcının profil satırı olmadığı için kota sayımı anlamını yitirir — en
# kötü hâlde sınırsız ücretsiz sorgu demektir. Bu yüzden eşleşmiyorlarsa
# üyelik hiç açılmıyor: site misafir moduna düşüyor, kapı da nedenini
# söylüyor, hangi projeler olduğu sunucu kaydına yazılıyor.


def _ref(adres: str | None) -> str | None:
    """Adresin ilk etiketi: https://<ref>.supabase.co → <ref>."""
    if not adres:
        return None
    try:
        host = urlsplit(adres).hostname or ""
    except ValueError:
        return None
    etiket, _, kalan = host.partition(".")
    return etiket if etiket and kalan else None


def _dsn_ref(dsn: str | None) -> str | None:
    """DSN'in gösterdiği proje. Havuz kullanıcısı `rol.<ref>` biçiminde
    taşıyor, doğrudan bağlantı ise `db.<ref>.supabase.co` konağında."""
    if not dsn:
        return None
    try:
        parca = urlsplit(dsn)
        kullanici = unquote(parca.username or "")
        host = parca.hostname or ""
    except ValueError:
        return None
    _, _, sonek = kullanici.partition(".")
    if sonek:
        return sonek
    etiketler = host.split(".")
    return etiketler[1] if len(etiketler) > 2 and etiketler[0] == "db" else None


def project_refs() -> tuple[str | None, str | None]:
    """(SUPABASE_URL'in projesi, DSN'in projesi); okunamayan None."""
    return _ref(_url()), _dsn_ref(_quota_dsn())


_uyumsuzluk_yazildi = False


def single_project() -> bool:
    """İki bağlantı aynı projeyi mi gösteriyor? Biri proje kimliği
    taşımıyorsa engellemiyoruz: yerel geliştirmede DSN'de ref olmuyor."""
    global _uyumsuzluk_yazildi
    url_ref, dsn_ref = project_refs()
    if not url_ref or not dsn_ref or url_ref == dsn_ref:
        return True
    if not _uyumsuzluk_yazildi:
        logger.error(
            "Üyelik kapatıldı: SUPABASE_URL %s projesini, SUPABASE_QUOTA_DSN %s "
            "projesini gösteriyor. İkisi tek proje olmalı.", url_ref, dsn_ref)
        _uyumsuzluk_yazildi = True
    return False


def configured() -> bool:
    """Üyelik için API adresi, açık anahtar ve kota bağlantısı gerekir —
    üstelik son ikisi aynı Supabase projesini göstermek zorunda."""
    return bool(_url() and _anon_key() and _quota_dsn()) and single_project()


def public_config() -> dict[str, str]:
    """Ön yüzün giriş akışı için gereken, herkese açık iki değer."""
    return {"supabase_url": _url() or "", "supabase_anon_key": _anon_key() or ""}


# ───────────────────── Yayın kapısı: hazırlık sondası ─────────────────────
#
# Üyeliğin bozulma biçimi sessiz: üç değişkenden biri eksikse site açık moda
# düşer, kota rolünde LOGIN kapalıysa her değerleme 502 olur. İkisi de
# `/api/health`'e yeşil görünür, çünkü o yol yalnızca sürümü söylüyor.
#
# Buradaki sonda bunu kapatıyor. Yazma yapmaz: bağlanır, rolün üç kota
# fonksiyonunu çağırma yetkisi olup olmadığını sorar, çıkar. Bağlanmanın
# kendisi parolayı ve LOGIN'i kanıtlıyor.
#
# E-posta gönderimi buradan sınanamaz: postayı Supabase atıyor, biz değil, ve
# SMTP ayarı dışarıya hiç görünmüyor. Onu yalnız gerçek bir kayıt kanıtlar;
# sonda bunu uydurmak yerine açıkça "doğrulanamaz" diyor.

PROBE_FUNCTIONS = (
    "public.degerix_sorgu_ac(uuid, text, text, double precision, double precision, numeric, text, text)",
    "public.degerix_sorgu_sonuc(uuid, bigint, numeric, numeric)",
    "public.degerix_sorgu_iptal(uuid, bigint)",
)

# to_regprocedure önce sorulmalı: has_function_privilege olmayan bir imzayla
# çağrılırsa hata atıyor, yani eksik şema "yetki yok" gibi görünüyordu.
PROBE_QUERY = """
    select current_user,
           count(*) filter (where to_regprocedure(imza) is null),
           count(*) filter (where to_regprocedure(imza) is not null
                              and not has_function_privilege(current_user, to_regprocedure(imza), 'execute'))
      from unnest(%s::text[]) as imza
"""

# 28P01 parola yanlış, 28000 rolde LOGIN kapalı. İkisini İngilizce hata
# metninden değil durum kodundan ayırıyoruz.
LOGIN_REFUSED = frozenset({"28P01", "28000"})
PROBE_TIMEOUT_S = 5


def _probe_quota() -> dict[str, Any]:
    dsn = _quota_dsn()
    if not dsn:
        return {"durum": "tanimsiz", "aciklama": "SUPABASE_QUOTA_DSN tanımlı değil."}
    try:
        with psycopg.connect(
            dsn, connect_timeout=PROBE_TIMEOUT_S, prepare_threshold=None,
            sslmode="verify-full", sslrootcert="system",
        ) as connection, connection.cursor() as cursor:
            cursor.execute(f"set local statement_timeout = '{PROBE_TIMEOUT_S}s'")
            cursor.execute(PROBE_QUERY, (list(PROBE_FUNCTIONS),))
            rol, eksik, yetkisiz = cursor.fetchone()
    except psycopg.OperationalError as hata:
        if getattr(hata, "sqlstate", None) in LOGIN_REFUSED:
            return {"durum": "giris_reddedildi", "aciklama":
                    "Kota rolü bağlanamadı: parola yanlış ya da rolde LOGIN kapalı."}
        return {"durum": "ulasilamadi", "aciklama": "Kota veritabanına ulaşılamadı."}
    except psycopg.Error:
        return {"durum": "hata", "aciklama": "Kota veritabanı beklenmeyen bir yanıt verdi."}
    if eksik:
        return {"durum": "eksik_sema", "aciklama":
                f"{eksik} kota fonksiyonu yok; migration'lar uygulanmamış."}
    if yetkisiz:
        return {"durum": "yetki_yok", "aciklama":
                f"{yetkisiz} kota fonksiyonu için çalıştırma yetkisi yok."}
    return {"durum": "hazir", "rol": rol}


async def _probe_auth() -> dict[str, Any]:
    url, key = _url(), _anon_key()
    if not url:
        return {"durum": "tanimsiz", "aciklama": "SUPABASE_URL tanımlı değil."}
    if not key:
        return {"durum": "anahtar_gecersiz", "aciklama":
                "SUPABASE_ANON_KEY yok ya da açık anahtar değil."}
    try:
        async with httpx.AsyncClient(timeout=PROBE_TIMEOUT_S) as client:
            response = await client.get(f"{url}/auth/v1/settings", headers={"apikey": key})
    except httpx.HTTPError:
        return {"durum": "ulasilamadi", "aciklama": "Kimlik servisine ulaşılamadı."}
    if response.status_code >= 400:
        return {"durum": "reddedildi", "aciklama":
                "Kimlik servisi açık anahtarı kabul etmedi."}
    try:
        ayarlar = response.json()
    except ValueError:
        return {"durum": "hata", "aciklama": "Kimlik servisi okunamayan bir yanıt verdi."}
    eposta = bool((ayarlar.get("external") or {}).get("email"))
    kayit_kapali = bool(ayarlar.get("disable_signup"))
    dogrulamasiz = bool(ayarlar.get("mailer_autoconfirm"))
    if not eposta:
        return {"durum": "eposta_kapali", "aciklama": "E-posta sağlayıcısı kapalı."}
    if kayit_kapali:
        return {"durum": "kayit_kapali", "aciklama": "Yeni kayıt panelde kapatılmış."}
    if dogrulamasiz:
        return {"durum": "dogrulama_kapali", "aciklama":
                "mailer_autoconfirm açık: e-posta doğrulanmadan hesap açılıyor."}
    return {"durum": "hazir"}


POSTA_NOTU = ("SMTP buradan sınanamaz: postayı Supabase atıyor ve ayar dışarıya "
              "görünmüyor. Gerçek bir kayıtla kod geldiğini doğrulayın.")


def _probe_project() -> dict[str, Any]:
    """İki bağlantının tek projeyi gösterdiğini doğrular. Proje
    kimliklerini yanıta yazmıyor: kapı kimlik doğrulaması istemiyor."""
    url_ref, dsn_ref = project_refs()
    if not url_ref or not dsn_ref:
        return {"durum": "dogrulanamaz", "aciklama":
                "Bağlantılardan proje kimliği okunamadı, karşılaştırılamıyor."}
    if url_ref != dsn_ref:
        return {"durum": "uyusmuyor", "aciklama":
                "SUPABASE_URL ile SUPABASE_QUOTA_DSN iki ayrı Supabase projesini "
                "gösteriyor; üyelik bu yüzden kapalı. Hangileri olduğu sunucu "
                "kaydında yazıyor."}
    return {"durum": "tek"}


async def readiness() -> dict[str, Any]:
    """Üyelik üretime hazır mı? Hiçbir şey yazmaz, hiçbir posta göndermez."""
    kimlik, kota = await asyncio.gather(
        _probe_auth(), asyncio.to_thread(_probe_quota))
    proje = _probe_project()
    return {
        "hazir": (kimlik["durum"] == "hazir" and kota["durum"] == "hazir"
                  and proje["durum"] != "uyusmuyor"),
        "yapilandirildi": configured(),
        "kimlik": kimlik,
        "kota": kota,
        "proje": proje,
        "posta": {"durum": "dogrulanamaz", "aciklama": POSTA_NOTU},
    }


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
