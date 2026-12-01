import re
from pathlib import Path


STATIC = Path(__file__).resolve().parents[1] / "static"


def test_cerez_tablosu_islevsel_anahtarlari_kapsar():
    script = (STATIC / "cerez.js").read_text(encoding="utf-8")
    html = (STATIC / "cerez.html").read_text(encoding="utf-8")
    anahtar_listesi = script.split("const ISLEVSEL_ANAHTARLAR = [", 1)[1].split("];", 1)[0]
    uygulama = re.findall(r'"([^"]+)"', anahtar_listesi)
    belge = [
        anahtar
        for anahtar, tur in re.findall(r"<tr><td><code>([^<]+)</code></td><td>[^<]+</td><td>([^<]+)</td></tr>", html)
        if tur.startswith("İşlevsel")
    ]
    assert sorted(uygulama) == sorted(belge)
