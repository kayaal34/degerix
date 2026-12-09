import asyncio

import httpx
import pytest
from fastapi import HTTPException

from app import tapusor


def test_missing_connection_is_not_an_empty_market(client, monkeypatch):
    monkeypatch.delenv("TAPUSOR_CLIENT_SECRET", raising=False)
    assert client.get("/api/health").json()["listing_feed"] is False
    assert client.get("/api/listings/nearby?lat=40&lng=29").status_code == 503
    assert client.get("/api/listings/nearby?lat=40&lng=29&radius=3000").status_code == 422


def test_provider_auth_refresh_cache_paging_and_whitelist(monkeypatch):
    monkeypatch.setenv("TAPUSOR_CLIENT_ID", "test-id")
    monkeypatch.setenv("TAPUSOR_CLIENT_SECRET", "test-secret")
    calls = []

    def reply(request):
        calls.append(request.url.path)
        if request.url.path.endswith("/token"):
            return httpx.Response(200, json={"access_token": "test", "expires_in": 900})
        if len(calls) == 2:
            return httpx.Response(401)
        assert request.url.params["category"] == "3"
        assert request.url.params["live"] == "0"
        assert request.url.params["offset"] == "20"
        items = [dict(listing_id=str(n), first_price=2000, last_price=1500, area_m2=20,
                      first_seen="2026-08-10", last_seen="2026-10-01", phone="unused") for n in range(20)]
        return httpx.Response(200, json={"data": {"items": items}})

    async def run():
        feed = tapusor.Feed()
        feed.client = httpx.AsyncClient(base_url=tapusor.BASE+"/", transport=httpx.MockTransport(reply))
        try:
            args = (40, 29, 1000, 365, False, 1)
            result, duplicate = await asyncio.gather(feed.fetch(*args), feed.fetch(*args))
            assert duplicate == result
            assert result["next_page"] == 2
            assert result["items"][0]["last_price"] == 1500
            assert "phone" not in result["items"][0]
            assert len(calls) == 4
        finally:
            await feed.close()
    asyncio.run(run())


@pytest.mark.parametrize("status,body,expected", [
    (404, {"error": {"code":"no_data"}}, 200), (200, {"data": {"unknown": []}}, 502),
    (429, {}, 429), (403, {}, 503), (500, {}, 502),
])
def test_upstream_states(monkeypatch, status, body, expected):
    monkeypatch.setenv("TAPUSOR_CLIENT_ID", "test")
    monkeypatch.setenv("TAPUSOR_CLIENT_SECRET", "test")
    async def run():
        feed = tapusor.Feed()
        feed.client = httpx.AsyncClient(base_url=tapusor.BASE+"/", transport=httpx.MockTransport(
            lambda req: httpx.Response(200, json={"access_token":"test"}) if req.url.path.endswith("token")
            else httpx.Response(status, json=body)))
        try:
            if expected == 200:
                assert await feed.fetch(40,29,1000,365,False,0) == {"items": [], "next_page": None}
            else:
                with pytest.raises(HTTPException) as err:
                    await feed.fetch(40,29,1000,365,False,0)
                assert err.value.status_code == expected
        finally:
            await feed.close()
    asyncio.run(run())


# ─────────────────── Bütçe: ziyaretçi üyenin hakkını yemesin ───────────────────
#
# Tek havuzken sayfayı yenileyip duran bir ziyaretçi saatin bütçesini
# bitirebiliyordu; sorgu hakkını ödemiş bir üye de aynı 429'a çarpıyordu.

def _yanit(request):
    if request.url.path.endswith("/token"):
        return httpx.Response(200, json={"access_token": "test", "expires_in": 900})
    return httpx.Response(200, json={"data": []})


def _besle(monkeypatch, toplam, ziyaretci=None):
    monkeypatch.setenv("TAPUSOR_CLIENT_ID", "test")
    monkeypatch.setenv("TAPUSOR_CLIENT_SECRET", "test")
    monkeypatch.setenv("TAPUSOR_REQUESTS_PER_HOUR", str(toplam))
    if ziyaretci is None:
        monkeypatch.delenv("TAPUSOR_GUEST_REQUESTS_PER_HOUR", raising=False)
    else:
        monkeypatch.setenv("TAPUSOR_GUEST_REQUESTS_PER_HOUR", str(ziyaretci))
    feed = tapusor.Feed()
    feed.client = httpx.AsyncClient(base_url=tapusor.BASE + "/",
                                    transport=httpx.MockTransport(_yanit))
    return feed


async def _sorgu(feed, sira, tam_pay):
    """Her sorgu farklı yarıçapla: önbellek bütçeyi tüketmiyor."""
    return await feed.fetch(40, 29, 100 + sira, 365, False, 0, tam_pay=tam_pay)


def test_ziyaretci_payi_bitince_uye_hala_sorgulayabiliyor(monkeypatch):
    feed = _besle(monkeypatch, toplam=4, ziyaretci=2)

    async def senaryo():
        try:
            for sira in range(2):
                await _sorgu(feed, sira, tam_pay=False)
            with pytest.raises(HTTPException) as tutulan:
                await _sorgu(feed, 2, tam_pay=False)
            assert tutulan.value.status_code == 429
            assert "Ziyaretçiler" in tutulan.value.detail
            # Üyeye ayrılan pay duruyor.
            assert await _sorgu(feed, 3, tam_pay=True) == {"items": [], "next_page": None}
        finally:
            await feed.close()

    asyncio.run(senaryo())


def test_toplam_butce_bitince_uye_de_duruyor(monkeypatch):
    """Bölme sağlayıcının kotasını aşmak için bir kapı değil."""
    feed = _besle(monkeypatch, toplam=2, ziyaretci=1)

    async def senaryo():
        try:
            for sira in range(2):
                await _sorgu(feed, sira, tam_pay=True)
            with pytest.raises(HTTPException) as tutulan:
                await _sorgu(feed, 2, tam_pay=True)
            assert tutulan.value.status_code == 429
            assert "Sunucunun" in tutulan.value.detail
        finally:
            await feed.close()

    asyncio.run(senaryo())


def test_pay_verilmezse_yarisi(monkeypatch):
    monkeypatch.setenv("TAPUSOR_REQUESTS_PER_HOUR", "60")
    monkeypatch.delenv("TAPUSOR_GUEST_REQUESTS_PER_HOUR", raising=False)
    assert tapusor._budget() == (60, 30)


def test_uyelik_kapaliyken_herkes_tam_pay(client, monkeypatch):
    """Üyelik yokken ziyaretçi diye ikinci sınıf bir kullanıcı da yok."""
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    cagrilar = []

    async def sahte(*_a, **k):
        cagrilar.append(k)
        return {"items": [], "next_page": None}

    monkeypatch.setattr(tapusor.feed, "fetch", sahte)
    client.get("/api/listings/nearby?lat=40&lng=29")
    assert cagrilar == [{"tam_pay": True}]
