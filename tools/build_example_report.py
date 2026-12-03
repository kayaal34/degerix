"""Generate the public parcel valuation example from the repository data.

Run from the repository root:
    python -m tools.build_example_report --date YYYY-MM-DD --revision COMMIT
"""
import argparse
from datetime import date
from html import escape
from pathlib import Path
import re
import subprocess
from urllib.parse import urlencode

from app import market, urbanity
from app.valuation import estimate

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "static" / "index.html"
START = "<!-- ORNEK RAPOR BASI -->"
END = "<!-- ORNEK RAPOR SONU -->"
MODEL_INPUTS = (
    "app/costs.py", "app/data.py", "app/evds.py", "app/evds_series.py",
    "app/geo.py", "app/market.py", "app/model_params.py", "app/static_data",
    "app/surroundings.py", "app/urbanity.py", "app/valuation.py",
)


def number(value: int | float) -> str:
    result = f"{value:,.2f}".rstrip("0").rstrip(".")
    return result.translate(str.maketrans(",.", ".,"))


def render(generated: date, revision: str) -> str:
    lat, lng = 40.369137, 28.89647
    area = 4683.02
    housing = market.snapshot_price("Bursa")
    assert housing is not None
    result = estimate(
        area_m2=area, usage="konut", housing=housing, urban=urbanity.describe(lat, lng),
        kaks=1.2, deed="tam", road="var", utilities="var", view="yok",
    )
    url = "harita.html?" + urlencode({"lat":lat, "lng":lng, "mahalle":39428, "ada":1503, "parsel":17})
    scenarios = "".join(
        f"<li><strong>{escape(item.label)}</strong><span>{number(item.value)} TL</span></li>"
        for item in result.scenarios
    )
    factors = "".join(
        f"<li><strong>{escape(item.label)}</strong><span>{escape(item.detail)}</span></li>"
        for item in result.factors
    )
    return f"""    <!-- Üretim: python -m tools.build_example_report --date {generated.isoformat()} --revision {revision} -->
    <section class="home-shell home-example" id="ornek" aria-labelledby="ornek-baslik">
      <div class="rapor-giris"><h2 id="ornek-baslik">Örnek parsel raporu</h2>
      <p>Mudanya’dan bir örnek üzerinden değer aralığını, modelin girdilerini ve hesap adımlarını keşfedin.</p></div>
      <details class="report-sample">
        <summary class="home-specimen">
          <strong class="specimen-title">Mudanya, Bursa</strong>
          <span class="specimen-meta">Ömerbey · 1503 ada / 17 parsel · {number(area)}&nbsp;m²</span>
          <span class="specimen-arrow" aria-hidden="true"></span>
        </summary>
        <div class="sample-body">
          <nav class="rapor-bolumleri" aria-label="Rapor bölümleri">
            <a href="#summary-title"><strong>Değer aralığı</strong><span>Alt, üst ve orta tahmin</span></a>
            <a href="#parcel-source"><strong>Parsel kaydı</strong><span>Tapu ve örnek girdiler</span></a>
            <a href="#data-source"><strong>Veri kaynakları</strong><span>Fiyat dönemi ve model</span></a>
            <a href="#scenarios-title"><strong>Fiyat senaryoları</strong><span>Modelin üç senaryosu</span></a>
            <a href="#factors-title"><strong>Hesabın dayanakları</strong><span>Değeri etkileyen bilgiler</span></a>
          </nav>
          <section class="sample-summary" aria-labelledby="summary-title">
            <h2 id="summary-title">Modelin tahmin aralığı</h2>
            <strong class="sample-total">{number(result.low)} – {number(result.high)} TL</strong>
            <p>Orta tahmin <strong>{number(result.total)} TL</strong> · Örnek hesap <time datetime="{generated.isoformat()}">{generated.strftime("%d.%m.%Y")}</time></p>
            <p>{number(result.unit_price)} TL/m² · {escape(result.settlement)}</p>
          </section>
          <div class="sample-grid">
            <section class="sample-card" aria-labelledby="parcel-source">
              <h2 id="parcel-source">Kayıt ve varsayımlar</h2>
              <dl>
                <dt>TKGM kaydı</dt><dd>Arsa · {number(area)} m²</dd>
                <dt>Örnek hesap girdisi</dt><dd>Konut kullanımı · KAKS 1,20</dd>
                <dt>Örnek beyanlar</dt><dd>Müstakil tapu, yol cephesi, elektrik ve su var. Manzara yok.</dd>
              </dl>
              <p>İmar ve diğer beyanlar örnek hesap için seçildi. Belediyeden doğrulanmış imar bilgisi kullanılmadı.</p>
            </section>
            <section class="sample-card" aria-labelledby="data-source">
              <h2 id="data-source">Veri dönemi ve model</h2>
              <dl>
                <dt>Konut fiyatı</dt><dd>Bursa · {number(housing.value)} TL/m² · {escape(housing.period)}</dd>
                <dt>Fiyat kaynağı</dt><dd>{escape(housing.source)}</dd>
                <dt>Rapor tarihi</dt><dd><time datetime="{generated.isoformat()}">{generated.strftime("%d.%m.%Y")}</time></dd>
                <dt>Model kodu</dt><dd><a href="https://github.com/kayaal34/degerix/tree/{revision}">{revision[:7]}</a></dd>
              </dl>
            </section>
          </div>
          <section class="sample-card">
            <h2 id="scenarios-title">Fiyat senaryoları</h2>
            <ul class="sample-scenarios">{scenarios}</ul>
            <p>Tutarlar model senaryolarıdır. Bu örnek için ilan fiyatı, gerçekleşmiş satış veya ihale bedeli kullanılmadı.</p>
          </section>
          <section class="sample-card">
            <h2 id="factors-title">Hesabın dayanakları</h2>
            <p><strong>{escape(result.base_label)}</strong> · {escape(result.base_detail)}</p>
            <ul class="sample-factors">{factors}</ul>
          </section>
          <footer class="sample-note">
            <p>Bu örnek tarihli bir ön tahmindir. Lisanslı değerleme raporu yerine geçmez ve resmî işlemlerde dayanak olarak kullanılamaz.</p>
            <p>Bu örnek, depodaki konut fiyatı kopyası ve yukarıdaki varsayımlarla üretildi.
              Yeni bir sorgunun sonucu, fiyat kaynağına, veri dönemine, verdiğiniz
              yanıtlara ve kullanılabilen çevre verilerine göre değişebilir.</p>
            <a href="{escape(url)}">Güncel sorgu için parseli haritada aç</a>
          </footer>
        </div>
      </details>
    </section>
"""


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--date", required=True, type=date.fromisoformat)
    parser.add_argument("--revision", required=True)
    args = parser.parse_args()
    if not re.fullmatch(r"[0-9a-f]{40}", args.revision):
        parser.error("--revision tam Git commit kimliği olmalı")
    try:
        diff = subprocess.run(
            ["git", "diff", "--quiet", args.revision, "--", *MODEL_INPUTS],
            cwd=ROOT, capture_output=True,
        )
    except FileNotFoundError:
        parser.error("Model sürümünü doğrulamak için Git gerekli.")
    if diff.returncode != 0:
        parser.error("--revision, çalışma dizinindeki model kodu ve verileriyle eşleşmeli.")
    page = OUTPUT.read_text(encoding="utf-8")
    before, start, remaining = page.partition(START)
    _, end, after = remaining.partition(END)
    if not (start and end):
        parser.error("Ana sayfada örnek rapor işaretçileri bulunamadı.")
    report = render(args.date, args.revision).strip("\n")
    OUTPUT.write_text(f"{before}{start}\n{report}\n    {end}{after}", encoding="utf-8")


if __name__ == "__main__":
    main()
