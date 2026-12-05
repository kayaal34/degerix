"""Yayın kapısı: üyeliğin sessizce ölü kalmadığını sınar.

Bu dosyanın derdi tek bir tuzak. Üyelik iki biçimde bozuluyor ve ikisi de
hiçbir hata vermiyor: üç ortam değişkeninden biri eksikse site açık moda
düşüyor, kota rolünde LOGIN kapalıysa her değerleme 502 oluyor. `/api/health`
ikisinde de "ok" diyor. Sonda bunları ayırt etmeli ve ne gördüğünü söylemeli.
"""

import httpx
import psycopg
import pytest

from app import accounts

PAROLA = "s3cr3t-kota-parolasi"
DSN = f"postgresql://degerix_quota.proje:{PAROLA}@havuz.ornek:6543/postgres"
URL = "https://proje.ornek.co"
ANAHTAR = "sb_publishable_test"

AYARLAR_HAZIR = {"external": {"email": True}, "disable_signup": False, "mailer_autoconfirm": False}


class GirisReddedildi(psycopg.OperationalError):
    """Rolde LOGIN kapalı: PostgreSQL 28000 döner."""

    sqlstate = "28000"


class ParolaYanlis(psycopg.OperationalError):
    sqlstate = "28P01"


class _Cursor:
    def __init__(self, satir):
        self.satir = satir

    def execute(self, *_args):
        return None

    def fetchone(self):
        return self.satir

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


class _Baglanti:
    def __init__(self, satir):
        self.satir = satir

    def cursor(self):
        return _Cursor(self.satir)

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


@pytest.fixture
def uyelik_ortami(monkeypatch):
    """Üç değişken de tanımlı; ağa ve veritabanına gerçekten çıkılmaz."""
    monkeypatch.setenv("SUPABASE_URL", URL)
    monkeypatch.setenv("SUPABASE_ANON_KEY", ANAHTAR)
    monkeypatch.setenv("SUPABASE_QUOTA_DSN", DSN)


def kota_yanit(monkeypatch, satir=None, hata=None):
    def connect(*_args, **_kwargs):
        if hata is not None:
            raise hata
        return _Baglanti(satir)

    monkeypatch.setattr(accounts.psycopg, "connect", connect)


def kimlik_yanit(monkeypatch, cevap):
    """`cevap` hazır bir yanıt ya da isteği alan bir işleyici olabilir.
    Gerçek sınıf yama ÖNCESİNDE yakalanmalı: içeride okunursa fabrika
    kendini çağırır."""
    gercek = httpx.AsyncClient
    isleyici = cevap if callable(cevap) else (lambda _: cevap)

    def fabrika(**kwargs):
        return gercek(transport=httpx.MockTransport(isleyici), **kwargs)

    monkeypatch.setattr(accounts.httpx, "AsyncClient", fabrika)


# ───────────────────────────── /api/health ─────────────────────────────

def test_saglik_kontrolu_uyelik_kopukken_de_200(client):
    """Render'ın kontrolü buraya bakıyor. Üyelik kopuksa site misafir
    modunda çalışmaya devam ediyor; yeniden başlatmak bir şeyi düzeltmez."""
    yanit = client.get("/api/health")
    assert yanit.status_code == 200
    assert yanit.json()["status"] == "ok"
    assert yanit.json()["membership"] is False


def test_saglik_kontrolu_uyeligi_bildiriyor(client, uyelik_ortami):
    assert client.get("/api/health").json()["membership"] is True


# ───────────────────────── /api/health/uyelik ─────────────────────────

def test_hicbir_sey_tanimli_degilse_503(client):
    yanit = client.get("/api/health/uyelik")
    assert yanit.status_code == 503
    govde = yanit.json()
    assert govde["hazir"] is False
    assert govde["yapilandirildi"] is False
    assert govde["kimlik"]["durum"] == "tanimsiz"
    assert govde["kota"]["durum"] == "tanimsiz"


def test_her_sey_yerindeyse_200(client, uyelik_ortami, monkeypatch):
    kota_yanit(monkeypatch, satir=("degerix_quota", 0, 0))
    kimlik_yanit(monkeypatch, httpx.Response(200, json=AYARLAR_HAZIR))
    yanit = client.get("/api/health/uyelik")
    assert yanit.status_code == 200
    assert yanit.json()["hazir"] is True
    assert yanit.json()["kota"]["durum"] == "hazir"


def test_yanit_onbellege_alinmaz(client):
    assert client.get("/api/health/uyelik").headers["Cache-Control"] == "no-store"


# ───────────────────────────── Kota sondası ─────────────────────────────

@pytest.mark.parametrize("hata, beklenen", [
    (GirisReddedildi("role is not permitted to log in"), "giris_reddedildi"),
    (ParolaYanlis("password authentication failed"), "giris_reddedildi"),
    (psycopg.OperationalError("connection timed out"), "ulasilamadi"),
    (psycopg.ProgrammingError("beklenmeyen"), "hata"),
])
def test_kota_hatalari_ayirt_ediliyor(client, uyelik_ortami, monkeypatch, hata, beklenen):
    """LOGIN kapalı olması ile veritabanına ulaşılamaması aynı şey değil:
    biri elle yapılmamış bir kurulum adımı, diğeri geçici bir kesinti."""
    kota_yanit(monkeypatch, hata=hata)
    kimlik_yanit(monkeypatch, httpx.Response(200, json=AYARLAR_HAZIR))
    govde = client.get("/api/health/uyelik").json()
    assert govde["kota"]["durum"] == beklenen
    assert govde["hazir"] is False


def test_sema_uygulanmamissa_yetki_hatasi_denmiyor(client, uyelik_ortami, monkeypatch):
    """Fonksiyon yoksa sorun yetki değil, eksik migration."""
    kota_yanit(monkeypatch, satir=("degerix_quota", 3, 0))
    kimlik_yanit(monkeypatch, httpx.Response(200, json=AYARLAR_HAZIR))
    assert client.get("/api/health/uyelik").json()["kota"]["durum"] == "eksik_sema"


def test_yetki_verilmemisse_soyluyor(client, uyelik_ortami, monkeypatch):
    kota_yanit(monkeypatch, satir=("degerix_quota", 0, 2))
    kimlik_yanit(monkeypatch, httpx.Response(200, json=AYARLAR_HAZIR))
    assert client.get("/api/health/uyelik").json()["kota"]["durum"] == "yetki_yok"


def test_sonda_yazma_yapmiyor(uyelik_ortami, monkeypatch):
    """Sonda bir yayın kapısı; çalıştırmanın kendisi veri değiştirmemeli."""
    cumleler: list[str] = []

    class Kayitci(_Cursor):
        def execute(self, sorgu, *_args):
            cumleler.append(sorgu)

    class KayitciBaglanti(_Baglanti):
        def cursor(self):
            return Kayitci(self.satir)

    monkeypatch.setattr(accounts.psycopg, "connect",
                        lambda *_a, **_k: KayitciBaglanti(("degerix_quota", 0, 0)))
    accounts._probe_quota()
    birlesik = " ".join(cumleler).lower()
    for yasak in ("insert", "update", "delete", "degerix_sorgu_ac("):
        assert yasak not in birlesik


# ──────────────────────────── Kimlik sondası ────────────────────────────

@pytest.mark.parametrize("ayarlar, beklenen", [
    ({"external": {"email": False}}, "eposta_kapali"),
    ({"external": {"email": True}, "disable_signup": True}, "kayit_kapali"),
    ({"external": {"email": True}, "mailer_autoconfirm": True}, "dogrulama_kapali"),
])
def test_panel_ayarlari_okunuyor(client, uyelik_ortami, monkeypatch, ayarlar, beklenen):
    """Panelde yanlış bir anahtar üyeliği çalışıyor gösterip doğrulamayı
    atlatabilir; kapı bunu da görmeli."""
    kota_yanit(monkeypatch, satir=("degerix_quota", 0, 0))
    kimlik_yanit(monkeypatch, httpx.Response(200, json=ayarlar))
    govde = client.get("/api/health/uyelik").json()
    assert govde["kimlik"]["durum"] == beklenen
    assert govde["hazir"] is False


def test_anahtar_reddedilirse_ulasilamadi_denmiyor(client, uyelik_ortami, monkeypatch):
    kota_yanit(monkeypatch, satir=("degerix_quota", 0, 0))
    kimlik_yanit(monkeypatch, httpx.Response(401, json={"message": "invalid"}))
    assert client.get("/api/health/uyelik").json()["kimlik"]["durum"] == "reddedildi"


def test_kimlik_servisine_ulasilamiyorsa(client, uyelik_ortami, monkeypatch):
    def patla(_request):
        raise httpx.ConnectError("yok")

    kota_yanit(monkeypatch, satir=("degerix_quota", 0, 0))
    kimlik_yanit(monkeypatch, patla)
    assert client.get("/api/health/uyelik").json()["kimlik"]["durum"] == "ulasilamadi"


# ───────────────────────────── Sızdırmıyor ─────────────────────────────

def test_posta_bacagi_uydurulmuyor(client, uyelik_ortami, monkeypatch):
    """SMTP sunucudan sınanamaz. Sonda bunu "hazır" diye geçiştirmemeli."""
    kota_yanit(monkeypatch, satir=("degerix_quota", 0, 0))
    kimlik_yanit(monkeypatch, httpx.Response(200, json=AYARLAR_HAZIR))
    assert client.get("/api/health/uyelik").json()["posta"]["durum"] == "dogrulanamaz"


def test_sir_sizdirmiyor(client, uyelik_ortami, monkeypatch):
    """Kapı kimlik doğrulaması istemiyor; o yüzden adres ve parola geçmemeli."""
    kota_yanit(monkeypatch, hata=GirisReddedildi("FATAL: role \"degerix_quota\" is not permitted to log in"))
    kimlik_yanit(monkeypatch, httpx.Response(200, json=AYARLAR_HAZIR))
    govde = client.get("/api/health/uyelik").text
    for sir in (PAROLA, "havuz.ornek", DSN, ANAHTAR, URL, "FATAL"):
        assert sir not in govde
