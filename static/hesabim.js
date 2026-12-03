/* Hesabım: abonelik durumu, sorgu geçmişi ve KVKK 11. madde hakları.
 *
 * Aydınlatma metni yazmak kolay; bu sayfa metinde söz verilen hakların
 * gerçekten işlediği yer. Verinin tamamı indirilebiliyor, geçmiş
 * temizlenebiliyor, hesap silinebiliyor.
 */

import * as hesap from "./hesap.js?v=4";

const $ = (seçici) => document.querySelector(seçici);
const tarih = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short" });
const para = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 0 });
const tamsayı = new Intl.NumberFormat("tr-TR");

let ayarlar = { url: "", anonKey: "" };
let profilKimligi = "";
let geçmişİstekSırası = 0;

function bölüm(ad, görünür) {
  const kutu = $(ad);
  if (kutu) kutu.hidden = !görünür;
}

function bilgi(mesaj, tür = "bilgi") {
  const kutu = $("#hesapMesaj");
  kutu.textContent = mesaj;
  kutu.dataset.tur = tür;
  kutu.hidden = !mesaj;
}

/* ---------- durum ---------- */

function durumuCiz(h) {
  const girisli = Boolean(h?.oturum);
  bölüm("#girisGerek", !girisli);
  bölüm("#hesapIcerik", girisli);
  if (!girisli) return null;

  $("#kimlikEposta").textContent = h.eposta ?? "—";

  const toplam = Math.max(0, Number(h.ucretsiz_hak) || 0);
  const kalan = Math.max(0, Math.min(toplam, Number(h.ucretsiz_kalan) || 0));
  $("#kotaGrafik").style.setProperty("--kota-oran", toplam ? `${100 * kalan / toplam}%` : "0%");
  $("#kotaSayi").textContent = tamsayı.format(kalan);
  $("#kotaEtiket").textContent = `${tamsayı.format(toplam)} ücretsiz sorgunun ${tamsayı.format(kalan)} tanesi kaldı`;

  const satırlar = [];
  if (h.abonelik) {
    satırlar.push(["Plan", hesap.planAdi(h.abonelik.plan)]);
    satırlar.push(["Plan hakkı", h.abonelik.kalan == null ? "Sınırsız" : `${h.abonelik.kalan} sorgu`]);
    if (h.abonelik.bitis) satırlar.push(["Bitiş", tarih.format(new Date(h.abonelik.bitis))]);
  } else {
    satırlar.push(["Plan", "Abonelik yok"]);
  }
  $("#planListe").replaceChildren(...satırlar.flatMap(([terim, değer]) => {
    const dt = document.createElement("dt");
    dt.textContent = terim;
    const dd = document.createElement("dd");
    dd.textContent = değer;
    return [dt, dd];
  }));
  return h;
}

/* ---------- profil ---------- */

function profilBilgi(mesaj) {
  const alan = $("#profilMesaj");
  alan.textContent = mesaj;
  alan.hidden = !mesaj;
}

async function profilIste(ayar = {}) {
  const jeton = await hesap.jeton();
  if (!jeton) throw new Error("Profilinizi düzenlemek için tekrar giriş yapın.");
  const sorgu = new URLSearchParams({ select: "id,full_name" });
  if (profilKimligi) sorgu.set("id", `eq.${profilKimligi}`);
  const yanıt = await fetch(`${ayarlar.url}/rest/v1/degerix_profiles?${sorgu}`, {
    ...ayar,
    headers: { ...ayar.headers, apikey: ayarlar.anonKey, Authorization: `Bearer ${jeton}` },
  });
  if (!yanıt.ok) throw new Error("Profil bilgileri alınamadı. Birazdan tekrar deneyin.");
  const profiller = await yanıt.json();
  if (profiller.length !== 1) throw new Error("Profil kaydı bulunamadı.");
  return profiller[0];
}

async function profiliCiz() {
  try {
    const profil = await profilIste();
    profilKimligi = profil.id;
    $("#profilAd").value = profil.full_name ?? "";
    bölüm("#profilFormu", true);
  } catch (sorun) {
    profilBilgi(sorun.message);
  }
}

async function profilKaydet(olay) {
  olay.preventDefault();
  const düğme = $("#btnProfilKaydet");
  if (düğme.disabled) return;
  düğme.disabled = true;
  profilBilgi("");
  try {
    await profilIste({
      method: "PATCH",
      headers: { "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify({ full_name: $("#profilAd").value.trim() || null }),
    });
    profilBilgi("Profiliniz kaydedildi.");
  } catch (sorun) {
    profilBilgi(sorun.message);
  } finally {
    düğme.disabled = false;
  }
}

/* ---------- geçmiş ---------- */

async function gecmisiCiz() {
  const sıra = ++geçmişİstekSırası;
  bölüm("#gecmisYukleniyor", true);
  bölüm("#gecmisHata", false);
  bölüm("#gecmisBos", false);
  bölüm("#gecmisTablo", false);
  bölüm("#gecmisBilgi", false);
  let kayıtlar = [];
  try {
    const jeton = await hesap.jeton();
    if (!jeton || !ayarlar.url) throw new Error("Oturum yok.");
    const yanıt = await fetch(
      `${ayarlar.url}/rest/v1/degerix_queries?select=created_at,province,district,parcel,area_m2,usage,unit_price,total,source&completed_at=not.is.null&history_cleared_at=is.null&order=created_at.desc&limit=50`,
      { headers: { apikey: ayarlar.anonKey, Authorization: `Bearer ${jeton}` } });
    if (!yanıt.ok) throw new Error("Geçmiş alınamadı.");
    kayıtlar = await yanıt.json();
    if (!Array.isArray(kayıtlar)) throw new Error("Geçmiş yanıtı geçersiz.");
  } catch {
    if (sıra === geçmişİstekSırası) bölüm("#gecmisHata", true);
    return;
  } finally {
    if (sıra === geçmişİstekSırası) bölüm("#gecmisYukleniyor", false);
  }
  if (sıra !== geçmişİstekSırası) return;

  const gövde = $("#gecmisGovde");
  if (!kayıtlar.length) {
    gövde.replaceChildren();
    bölüm("#gecmisBos", true);
    bölüm("#gecmisTablo", false);
    return;
  }
  bölüm("#gecmisBos", false);
  bölüm("#gecmisTablo", true);
  bölüm("#gecmisBilgi", kayıtlar.length === 50);
  gövde.replaceChildren(...kayıtlar.map((k) => {
    const tr = document.createElement("tr");
    const yer = [k.province, k.district].filter(Boolean).join(" / ") || "—";
    const hücreler = [
      tarih.format(new Date(k.created_at)),
      k.parcel ? `${yer} · ${k.parcel}` : yer,
      k.area_m2 == null ? "—" : `${tamsayı.format(k.area_m2)} m²`,
      k.total == null ? "—" : para.format(k.total),
      k.source === "free" ? "Ücretsiz" : "Abonelik",
    ];
    for (const metin of hücreler) {
      const td = document.createElement("td");
      td.textContent = metin;
      tr.append(td);
    }
    return tr;
  }));
}

/* ---------- KVKK hakları ---------- */

async function istek(yol, ayar = {}) {
  const jeton = await hesap.jeton();
  if (!jeton) throw new Error("Bu işlem için yeniden giriş yapın.");
  const yanıt = await fetch(yol, {
    ...ayar,
    headers: { ...(ayar.headers ?? {}), Authorization: `Bearer ${jeton}` },
  });
  if (!yanıt.ok) throw new Error("İşlem tamamlanamadı, birazdan tekrar deneyin.");
  return yanıt;
}

async function veriIndir() {
  bilgi("Verileriniz hazırlanıyor…");
  try {
    const yanıt = await istek("/api/account/data");
    const metin = JSON.stringify(await yanıt.json(), null, 2);
    const bağlantı = document.createElement("a");
    bağlantı.href = URL.createObjectURL(new Blob([metin], { type: "application/json" }));
    bağlantı.download = "degerix-verilerim.json";
    bağlantı.click();
    URL.revokeObjectURL(bağlantı.href);
    bilgi("Verilerinizin tamamı indirildi.");
  } catch (sorun) {
    bilgi(sorun.message, "hata");
  }
}

const onayPenceresi = $("#hesapOnay");
const onayYazi = $("#onayYazi");
const onayEylem = $("#onayEylem");
onayYazi.addEventListener("input", () => {
  onayEylem.disabled = onayYazi.value.trim().toLocaleUpperCase("tr-TR") !== "SİL";
});
onayPenceresi.querySelector("form").addEventListener("submit", (olay) => {
  if (olay.submitter === onayEylem && onayEylem.disabled) olay.preventDefault();
});

function onayAl(başlık, açıklama, eylem, yazılıOnay = false) {
  $("#onayBaslik").textContent = başlık;
  $("#onayAciklama").textContent = açıklama;
  bölüm("#onayYaziAlan", yazılıOnay);
  onayYazi.value = "";
  onayEylem.textContent = eylem;
  onayEylem.disabled = yazılıOnay;
  onayPenceresi.returnValue = "";
  return new Promise((resolve) => {
    onayPenceresi.addEventListener("close", () => resolve(onayPenceresi.returnValue === "onay"), { once: true });
    onayPenceresi.showModal();
  });
}

async function gecmisiTemizle() {
  const düğme = $("#btnGecmisTemizle");
  if (!(await onayAl("Sorgu geçmişi temizlensin mi?",
    "Parsel ve değerleme bilgileri silinir. Daha önce kullandığınız sorgu hakları kotanızda kayıtlı kalır.",
    "Geçmişi temizle"))) return;
  düğme.disabled = true;
  try {
    const sonuç = await (await istek("/api/account/history", { method: "DELETE" })).json();
    bilgi(`${sonuç.temizlenen ?? 0} kaydın künyesi silindi.`);
    await gecmisiCiz();
  } catch (sorun) {
    bilgi(sorun.message, "hata");
  } finally {
    düğme.disabled = false;
  }
}

async function hesabiSil() {
  const düğme = $("#btnHesapSil");
  if (!(await onayAl("Hesabınız silinsin mi?",
    "Hesabınız, aboneliğiniz ve bütün sorgu kayıtlarınız kalıcı olarak silinir.",
    "Hesabı sil", true))) return;
  düğme.disabled = true;
  try {
    await istek("/api/account", { method: "DELETE" });
    hesap.cikis();
    bilgi("Hesabınız ve bütün verileriniz silindi.");
    setTimeout(() => { location.href = "./"; }, 2500);
  } catch (sorun) {
    bilgi(sorun.message, "hata");
    düğme.disabled = false;
  }
}

/* ---------- kurulum ---------- */

async function baslat() {
  const yanıt = await fetch("/api/account").catch(() => null);
  const veri = yanıt && yanıt.ok ? await yanıt.json().catch(() => null) : null;
  if (veri?.uyelik === false) {
    bölüm("#uyelikKapali", true);
    bölüm("#girisGerek", false);
    bölüm("#hesapIcerik", false);
    return;
  }
  if (veri?.uyelik !== true) {
    bölüm("#hesapBaglantiHatasi", true);
    return;
  }
  ayarlar = { url: (veri.supabase_url || "").replace(/\/$/, ""), anonKey: veri.supabase_anon_key || "" };
  await hesap.kur(veri);
  const hak = hesap.hak();
  if (!hak) {
    bölüm("#hesapBaglantiHatasi", true);
    return;
  }
  $("#hesapCikis").addEventListener("click", () => {
    hesap.cikis();
    window.location.href = "giris.html?devam=hesabim.html";
  });
  $("#btnVeriIndir")?.addEventListener("click", veriIndir);
  $("#btnGecmisTemizle")?.addEventListener("click", gecmisiTemizle);
  $("#btnHesapSil")?.addEventListener("click", hesabiSil);
  $("#btnGecmisDene").addEventListener("click", gecmisiCiz);
  $("#profilFormu").addEventListener("submit", profilKaydet);
  if (durumuCiz(hak)) await Promise.all([profiliCiz(), gecmisiCiz()]);
}

document.addEventListener("degerix-oturum-kapandi", () => {
  if (!$("#hesapIcerik").hidden) durumuCiz(null);
});

bölüm("#hesapYedek", false);
bölüm("#hesapYukleniyor", true);
baslat().catch(() => bölüm("#hesapBaglantiHatasi", true))
  .finally(() => bölüm("#hesapYukleniyor", false));
