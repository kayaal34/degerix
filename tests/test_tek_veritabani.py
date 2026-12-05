"""Tek veritabanı: iki bağlantı aynı Supabase projesini göstermek zorunda.

Hesapta iki Değerix projesi vardı (üretim ve eski bir şema denemesi). Yanlış
olanın DSN'ini girmek hiçbir hata üretmez: kullanıcı bir projede doğrulanır,
sorgu hakkı diğerinde açılır. İkinci projede o kullanıcının profili olmadığı
için kota sayımı anlamsızlaşır — sessizce sınırsız ücretsiz sorgu. Bu dosya
o karışmanın imkânsız olduğunu sınıyor.
"""

import httpx
import pytest

from app import accounts
from test_yayin_kapisi import AYARLAR_HAZIR, PAROLA, kimlik_yanit, kota_yanit

A = "aajtahccfkvtjnyisrcb"
B = "pdupwhyffwflrxoabwpu"
ANAHTAR = "sb_publishable_test"
HAVUZ = "aws-0-eu-central-1.pooler.supabase.com:6543"

URL_A = f"https://{A}.supabase.co"
DSN_A = f"postgresql://degerix_quota.{A}:{PAROLA}@{HAVUZ}/postgres"
DSN_B = f"postgresql://degerix_quota.{B}:{PAROLA}@{HAVUZ}/postgres"
DSN_DOGRUDAN = f"postgresql://degerix_quota:{PAROLA}@db.{A}.supabase.co:5432/postgres"
DSN_YEREL = f"postgresql://degerix_quota:{PAROLA}@localhost:5432/postgres"


def ortam(monkeypatch, dsn, url=URL_A):
    monkeypatch.setenv("SUPABASE_URL", url)
    monkeypatch.setenv("SUPABASE_ANON_KEY", ANAHTAR)
    monkeypatch.setenv("SUPABASE_QUOTA_DSN", dsn)
    monkeypatch.setattr(accounts, "_uyumsuzluk_yazildi", False)


def sondalari_sustur(monkeypatch):
    """İki bacak da sağlıklı: kalan tek değişken proje eşleşmesi olsun."""
    kota_yanit(monkeypatch, satir=("degerix_quota", 0, 0))
    kimlik_yanit(monkeypatch, httpx.Response(200, json=AYARLAR_HAZIR))


@pytest.mark.parametrize("dsn", [DSN_A, DSN_DOGRUDAN])
def test_ayni_proje_uyeligi_aciyor(monkeypatch, dsn):
    """Havuz kullanıcısı `rol.<ref>`, doğrudan bağlantı `db.<ref>...`:
    proje kimliği iki biçimde de okunuyor."""
    ortam(monkeypatch, dsn)
    assert accounts.configured() is True
    assert accounts._probe_project()["durum"] == "tek"


def test_ayri_projeler_uyeligi_kapatiyor(monkeypatch):
    """Yanlış hakka izin vermektense üyeliği hiç açmamak yeğ."""
    ortam(monkeypatch, DSN_B)
    assert accounts.configured() is False


def test_hesap_ucu_misafir_moduna_dusuyor(client, monkeypatch):
    ortam(monkeypatch, DSN_B)
    assert client.get("/api/account").json()["uyelik"] is False


def test_kapi_iki_bacak_saglikliyken_de_itiraz_ediyor(client, monkeypatch):
    """Kota bağlanıyor, panel ayarları doğru — ama ayrı veritabanları."""
    ortam(monkeypatch, DSN_B)
    sondalari_sustur(monkeypatch)
    yanit = client.get("/api/health/uyelik")
    assert yanit.status_code == 503
    govde = yanit.json()
    assert govde["proje"]["durum"] == "uyusmuyor"
    assert govde["hazir"] is False
    assert govde["kota"]["durum"] == "hazir"


def test_proje_kimlikleri_yanitta_gecmiyor(client, monkeypatch):
    """Kapı açık bir uç; hangi projeler olduğunu dışarıya söylemiyor."""
    ortam(monkeypatch, DSN_B)
    sondalari_sustur(monkeypatch)
    govde = client.get("/api/health/uyelik").text
    assert A not in govde and B not in govde


def test_uyumsuzluk_sunucu_kaydina_yaziliyor(monkeypatch, caplog):
    """Ayrıntıyı yalnız işletmeci görüyor — ve tekrar tekrar değil."""
    ortam(monkeypatch, DSN_B)
    with caplog.at_level("ERROR"):
        assert accounts.configured() is False
        assert accounts.configured() is False
    kayitlar = [k for k in caplog.records if A in k.getMessage()]
    assert len(kayitlar) == 1
    assert B in kayitlar[0].getMessage()


def test_proje_okunamiyorsa_engellenmiyor(monkeypatch):
    """Yerel geliştirmede DSN proje kimliği taşımıyor; kapı bunu
    uydurmuyor, karşılaştıramadığını söylüyor."""
    ortam(monkeypatch, DSN_YEREL)
    assert accounts.configured() is True
    assert accounts._probe_project()["durum"] == "dogrulanamaz"
