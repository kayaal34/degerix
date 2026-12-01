import pytest

from app.errors import UpstreamError


def test_health_and_index(client):
    assert client.get("/api/health").json()["status"] == "ok"
    page = client.get("/")
    assert page.status_code == 200
    assert "Değerix" in page.text


def test_usages_mark_which_ones_are_zoned(client):
    zoned = {item["key"]: item["zoned"] for item in client.get("/api/usages").json()}
    assert zoned == {"konut": True, "ticari": True, "sanayi": True, "bag_bahce": False, "zeytinlik": False, "tarla": False}


def test_admin_lists(client):
    assert client.get("/api/provinces").json() == [{"id": 70, "name": "Muğla"}]
    assert client.get("/api/provinces/70/districts").json() == [{"id": 724, "name": "Bodrum"}]
    assert client.get("/api/districts/724/neighborhoods").json() == [{"id": 122420, "name": "Yeniköy"}]


def test_parcel_at_returns_tkgm_record_with_fixed_names(client):
    response = client.get("/api/parcels/at", params={"lat": 37.0385, "lng": 27.419})
    assert response.status_code == 200
    parcel = response.json()

    assert parcel["source"] == "tkgm"
    assert parcel["parcel_lookup"] is None
    assert (parcel["province"], parcel["district"], parcel["neighborhood"]) == ("Muğla", "Bodrum", "Yeniköy")
    assert (parcel["ada"], parcel["parsel"]) == ("1108", "6")
    assert parcel["area_m2"] == 467.87
    assert parcel["usage"] == "konut"
    assert parcel["geometry"]["type"] == "Polygon"
    assert abs(parcel["lat"] - 37.0385) < 1e-4


def test_parcel_at_falls_back_to_address_when_no_parcel(client):
    response = client.get("/api/parcels/at", params={"lat": 37.2, "lng": 27.5})
    assert response.status_code == 200
    parcel = response.json()
    assert parcel["source"] == "osm"
    assert parcel["parcel_lookup"] == "not_found"
    assert parcel["district"] == "Bodrum"
    assert parcel["area_m2"] is None and parcel["geometry"] is None


def test_parcel_at_falls_back_when_tkgm_is_down(client, fake_tkgm):
    fake_tkgm["/parsel/37.038500/27.419000/"] = UpstreamError("TKGM kapalı")
    response = client.get("/api/parcels/at", params={"lat": 37.0385, "lng": 27.419})
    assert response.status_code == 200
    assert response.json()["source"] == "osm"
    assert response.json()["parcel_lookup"] == "unavailable"


def test_parcel_at_retries_invalid_geometry_on_next_lookup(client, fake_tkgm):
    feature = fake_tkgm["/parsel/37.038500/27.419000/"]
    original_geometry = feature["geometry"]
    feature["geometry"] = {"type": "Polygon", "coordinates": []}
    params = {"lat": 37.0385, "lng": 27.419}

    fallback = client.get("/api/parcels/at", params=params)
    assert fallback.status_code == 200
    assert fallback.json()["source"] == "osm"
    assert fallback.json()["parcel_lookup"] == "unavailable"
    assert fallback.json()["geometry"] is None

    feature["geometry"] = original_geometry
    recovered = client.get("/api/parcels/at", params=params)
    assert recovered.status_code == 200
    assert recovered.json()["source"] == "tkgm"


def test_parcel_at_returns_502_when_tkgm_is_down_and_no_address_exists(client, fake_tkgm):
    fake_tkgm["/parsel/36.500000/27.500000/"] = UpstreamError("TKGM kapalı")
    response = client.get("/api/parcels/at", params={"lat": 36.5, "lng": 27.5})
    assert response.status_code == 502
    assert response.json()["detail"] == "TKGM kapalı"


def test_parcel_at_sea_returns_404_with_message(client):
    response = client.get("/api/parcels/at", params={"lat": 36.5, "lng": 27.5})
    assert response.status_code == 404
    assert "bulunamadı" in response.json()["detail"]


def test_parcel_at_rejects_points_outside_turkey(client):
    assert client.get("/api/parcels/at", params={"lat": 48.85, "lng": 2.35}).status_code == 422


@pytest.mark.parametrize("geometry_type", ["Polygon", "MultiPolygon"])
def test_parcel_by_number(client, fake_tkgm, geometry_type):
    if geometry_type == "MultiPolygon":
        feature = fake_tkgm["/parsel/122420/1108/6"]
        feature["geometry"] = {"type": "MultiPolygon", "coordinates": [feature["geometry"]["coordinates"]]}
    response = client.get("/api/parcels/122420/1108/6")
    assert response.status_code == 200
    assert response.json()["parsel"] == "6"
    assert response.json()["geometry"]["type"] == geometry_type


def test_parcel_by_number_not_found(client):
    response = client.get("/api/parcels/122420/1108/999")
    assert response.status_code == 404
    assert response.json()["detail"] == "1108 ada 999 parsel bu mahallede bulunamadı."


@pytest.mark.parametrize("geometry", [
    None,
    {"type": "Polygon", "coordinates": [[["27.4", 37.0], [27.4, 37.1], [27.5, 37.0]]]},
    {"type": "MultiPolygon", "coordinates": [[]]},
    {"type": "Polygon", "coordinates": [[[27.4, float("nan")], [27.4, 37.1], [27.5, 37.0]]]},
])
def test_parcel_by_number_rejects_invalid_geometry(client, fake_tkgm, geometry):
    fake_tkgm["/parsel/122420/1108/6"]["geometry"] = geometry
    response = client.get("/api/parcels/122420/1108/6")
    assert response.status_code == 502
    assert "geçersiz parsel geometrisi" in response.json()["detail"]


def test_parcel_by_number_rejects_non_numeric(client):
    assert client.get("/api/parcels/122420/12a/6").status_code == 422


def test_admin_list_upstream_error_is_502(client, fake_tkgm):
    fake_tkgm["/idariYapi/ilListe"] = UpstreamError("TKGM parsel servisine ulaşılamadı.")
    response = client.get("/api/provinces")
    assert response.status_code == 502
    assert "ulaşılamadı" in response.json()["detail"]


# Bodrum Yeniköy'de gerçek bir parsel; testler ağa çıkmaz, konut fiyatı kopyadan gelir
ESTIMATE = {"province": "Muğla", "area_m2": 467.87, "usage": "konut", "lat": 37.0385, "lng": 27.419}
ANSWERS = {"kaks": 1.2, "deed": "tam", "road": "var", "utilities": "var"}


def multipliers(body):
    return {factor["key"]: factor["multiplier"] for factor in body["factors"]}


def test_estimate_uses_official_housing_price_and_settlement_class(client):
    body = client.post("/api/estimate", json=ESTIMATE | ANSWERS).json()

    assert body["housing"]["province"] == "Muğla"
    assert body["housing"]["value"] > 20_000
    assert body["housing"]["live"] is False          # anahtar yok, kopya kullanıldı
    assert body["settlement"]
    assert body["basis"] in ("gelistirme", "taban")
    assert body["base_price"] > 0
    assert body["low"] < body["total"] < body["high"]
    assert body["unit_price"] > 0


def test_estimate_shows_the_development_calculation(client):
    body = client.post("/api/estimate", json=ESTIMATE | ANSWERS).json()
    development = body["development"]

    assert development["kaks"] == 1.2
    assert development["kaks_assumed"] is False
    assert development["buildable_m2"] == round(ESTIMATE["area_m2"] * 1.2)
    assert development["construction_cost"] > 10_000
    assert development["revenue"] > development["cost"] or body["basis"] == "taban"


def test_estimate_without_a_point_still_works(client):
    body = client.post("/api/estimate", json={"province": "Muğla", "area_m2": 1000, "usage": "tarla"}).json()
    assert body["basis"] == "arazi"
    assert body["development"] is None
    assert body["total"] > 0


def test_estimate_treats_missing_answers_as_unknown(client):
    body = client.post("/api/estimate", json=ESTIMATE).json()
    answers = {key: value for key, value in multipliers(body).items() if key in {"deed", "road", "utilities"}}

    assert answers == {"deed": 1.0, "road": 1.0, "utilities": 1.0}
    # Not değil, yalnızca uç durum uyarısı: ya boş ya tek bir cümle
    assert body["confidence"] in ("", "alışılmıştan geniş")
    assert body["share_value"] is None


def test_estimate_answers_change_value(client):
    good = client.post("/api/estimate", json=ESTIMATE | ANSWERS).json()
    bad = client.post("/api/estimate", json=ESTIMATE | ANSWERS | {"road": "yok", "utilities": "yok"}).json()
    assert bad["total"] < good["total"]


def test_estimate_returns_sale_scenarios(client):
    body = client.post("/api/estimate", json=ESTIMATE | ANSWERS).json()
    assert [s["key"] for s in body["scenarios"]] == ["acil", "piyasa", "tok"]
    assert all(s["label"] and s["timeframe"] for s in body["scenarios"])
    assert body["scenarios"][1]["value"] == body["total"]


def test_estimate_shared_deed_returns_share_value(client):
    body = client.post("/api/estimate", json=ESTIMATE | ANSWERS | {"deed": "hisseli", "share_pct": 50}).json()
    assert body["share_pct"] == 50
    assert abs(body["share_value"] - body["total"] / 2) <= body["total"] * 0.02


def test_estimate_does_not_depend_on_tkgm(client, fake_tkgm):
    for path in list(fake_tkgm):
        fake_tkgm[path] = UpstreamError("TKGM kapalı")
    response = client.post("/api/estimate", json=ESTIMATE | ANSWERS)
    assert response.status_code == 200
    assert response.json()["total"] > 0


def test_estimate_unknown_province_is_404(client):
    response = client.post("/api/estimate", json=ESTIMATE | {"province": "Atlantis"})
    assert response.status_code == 404
    assert "bulunamadı" in response.json()["detail"]


@pytest.mark.parametrize(
    "bad",
    [{"usage": "havaalanı"}, {"area_m2": 0}, {"kaks": 0}, {"kaks": 25},
     {"deed": "yarım"}, {"share_pct": 0}, {"share_pct": 150}, {"road": "belki"}, {"utilities": "?"},
     {"view": "belki"}, {"corner": "?"}, {"irrigation": "yarı"}],
)
def test_estimate_validation(client, bad):
    assert client.post("/api/estimate", json=ESTIMATE | bad).status_code == 422


def test_search(client):
    results = client.get("/api/search", params={"q": "Yalıkavak"}).json()
    assert results[0]["name"].startswith("Yalıkavak")
    assert client.get("/api/search", params={"q": "ab"}).status_code == 422

def test_boundary_drilldown_keeps_tkgm_geometry(client):
    data = client.get("/api/boundaries/districts/70").json()
    feature = data["features"][0]
    assert feature["properties"] == {"text": "Bodrum", "id": 724}
    assert feature["geometry"]["type"] == "Polygon"
    assert client.get("/api/boundaries/invalid/70").status_code == 422


def test_discovery_covers_all_provinces(client):
    catalog = client.get("/turkiye.json").json()
    features = client.get("/iller.geojson").json()["features"]
    cities = catalog["cities"]
    assert len(cities) == len(features) == 81
    assert set(cities) == {f["properties"]["text"] for f in features}
    assert len({v["group"] for v in cities.values()}) == 7
    assert all(len(catalog["regions"][v["region"]]["values"]) == 24 for v in cities.values())
