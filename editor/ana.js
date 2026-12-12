// Editörün ana akışı: ayrıştırma, görünümler, kısayollar, açılış.

'use strict';

// ====================================================================
// Örnek belge: ilk açılışta, kayıtlı taslak yoksa gösterilir.
// ====================================================================

const ORNEK = `::meta
başlık: Liman Gecesi
kahraman: Ece
hedef: 600
::

= Liman Gecesi [taslak]

;; Bu bir örnek belge. Sağda nasıl göründüğüne bak.
;; Üstten "Çalışma" moduna geçince notlar ve çizikler de görünür.
;; Sağdaki "Pano" ve "Oynat" sekmelerini de dene. Kısayollar için F1.

== Varış [gözden geçir]

::özet
Ece gece yarısı limana iner; son gemiyi kaçırmıştır.
::

{$kahraman} limana indiğinde saat çoktan ?? geçmişti.^[Saat 03:00 civarı olmalı, takvimle karşılaştır.]
Liman {sessizdi | ölü gibiydi | uyuyordu}. Rıhtımda tek bir fener yanıyordu.  >> fener sonra önemli olacak
~~Hava çok soğuktu.~~ Rüzgâr denizden /tuz ve pas/ kokusu getiriyordu.
Rıhtımdaki tabelada eski dilde tek kelime vardı: {vel'ardh = su toprağı}.

::sahne liman: gece, liman
(uzaktan bir düdük sesi)
@Ece: Kimse yok mu?
~ bu iş uzayacak
@Yaşlı_Bekçi: Son gemi ??saat kalktı, hanım. Bir sonraki sabah.
-> Bekçiye para teklif et  => rusvet
-> Fenere doğru yürü       => fener
::

::sahne rusvet: rıhtım
@Yaşlı_Bekçi: Paranı kendine sakla. {kırmızı: Ama şunu al} ve git buradan.
(avucuna paslı bir anahtar bırakır)
$anahtar
-> Fenere doğru yürü => fener
::

::sahne fener: fenerin dibi
(kapı kilitli, içeriden ışık sızıyor)
-> Anahtarla kapıyı aç => kapi ?anahtar
-> Kapıyı zorla        => kapi ?!anahtar
-> Limana dön          => liman
::

::sahne kapi: fenerin içi
Merdivenler yukarı, karanlığa doğru uzanıyordu.
::

== Fener [taslak]

::özet
Fenerin bekçisiyle ikinci karşılaşma.
::

Bu bölüm gerekli mi?  >? belki ikinci bölüme taşınmalı

::çekmece
Bekçi aslında Ece'nin dayısıydı. Fazla mı?
::

== Notlar

::sütunlar
::kişi Ece
yaş: 24
memleket: Kuzey limanları
Denizden korkar ama bunu kimseye söylemez.
::
||
::kişi Yaşlı Bekçi
yaş: bilinmiyor
Fenerin kırk yıllık bekçisi.
::
::

::zaman
412 | Liman kuruldu
419 | Fener ilk kez yandı
::

[x] Liman sahnesi
[~] Bekçinin adı
[ ] Fenerin hikâyesi
[-] Yağmur sahnesi

#taslak #liman @Ece
`;

// ====================================================================
// Ayrıştırma ve çizim
// Her tuşta sadece değişen satır renklenir (yazi.js). Yazmaya kısa bir ara verilince
// belgenin tamamı ayrıştırılır: renkler, uyarılar, kâğıt, pano, süreç paneli.
// ====================================================================

function ayristir(metin) {
  const ayar = { parcalar: true };
  if (durum.klasor) {
    ayar.dosya = durum.yol || durum.dosyaAdi;
    ayar.dahilOku = (yol) => {
      const d = durum.klasor.dosyalar.get(yol);
      return d ? d.metin : null;
    };
  }
  return Murekkep.ayristir(metin, ayar);
}

function ciz() {
  clearTimeout(cizimZamanlayici);
  cizimZamanlayici = null;
  const metin = kaynak.value;
  const belge = ayristir(metin);
  durum.belge = belge;
  durum.belgeMetni = metin;
  const k = durum.klasor;
  const dosyaVar = k ? (yol) => k.gorseller.has(yol) || k.dosyalar.has(yol) : undefined;
  durum.bakis = bolumBakisi(metin);
  durum.uyarilar = durum.bakis
    ? MurekkepDil.tanilar(durum.bakis, { dosya: durum.bakis.anaYol, dosyaVar }, metin)
    : Murekkep.kontrol(belge, { dosya: durum.yol || '', dosyaVar });
  durum.istatistik = Murekkep.istatistik(belge);

  durum.alternatifler.clear();
  durum.kisiKartlari.clear();
  Murekkep.gez(belge.cocuklar, (d, dosya) => {
    if (d.tur === 'alternatif' && !dosya) durum.alternatifler.set(d.altNo, d);
  });
  // Karakter kartları: bölüm dosyasındaysak kitabın bütününden
  Murekkep.gez((durum.bakis ? durum.bakis.kok : belge).cocuklar, (d) => {
    if (d.tur === 'blok' && d.ad === 'kişi' && d.arg) durum.kisiKartlari.set(Murekkep.kisiAnahtari(d.arg), d);
  });

  renkleriUygula(belge);
  if (durum.gorunum !== 'yazi') {
    if (durum.sekme === 'kagit') kagidiCiz();
    else if (durum.sekme === 'pano') panoyuCiz();
    else if (durum.sekme === 'oynat') oynatCiz();
  }
  durumCubugunuCiz();
  if (durum.surecAcik) sureciCiz();
}

// Bölüm dosyası: açık klasördeki başka bir dosya bunu (dolaylı da olsa) dahil ediyorsa,
// kitabın içinden bu dosyaya bakış. Uyarılar, {$ad} değerleri ve kartlar kitaba göre olur.
function bolumBakisi(metin) {
  const k = durum.klasor;
  if (!k || !durum.yol || !window.MurekkepDil) return null;
  const metinler = new Map();
  for (const [yol, d] of k.dosyalar) metinler.set(yol, yol === durum.yol ? metin : d.metin);
  const ana = MurekkepDil.anaBelgeBul(durum.yol, metinler);
  if (!ana) return null;
  const kok = Murekkep.ayristir(metinler.get(ana), { dosya: ana, dahilOku: (y) => (metinler.has(y) ? metinler.get(y) : null) });
  return MurekkepDil.baglam(kok, durum.yol, ana, metinler.get(ana));
}

// Belge metinle aynı değilse hemen ayrıştırır (bir işlem güncel ağaca ihtiyaç duyduğunda)
function guncelBelge() {
  if (durum.belgeMetni !== kaynak.value) ciz();
  return durum.belge;
}

let cizimZamanlayici = null;
let ilkIstek = 0;
function cizimIste() {
  const simdi = performance.now();
  if (!cizimZamanlayici) ilkIstek = simdi;
  clearTimeout(cizimZamanlayici);
  // Durmadan yazılsa da en geç yaklaşık bir saniyede bir çizilir
  const gecikme = simdi - ilkIstek > 900 ? 0 : kaynak.value.length > 40000 ? 300 : 140;
  cizimZamanlayici = setTimeout(ciz, gecikme);
}

// ====================================================================
// Mod, görünüm, sekmeler
// ====================================================================

function modSec(mod) {
  durum.mod = mod;
  basiliYap('[data-mod]', (b) => b.dataset.mod === mod);
  depo.yaz('mod', mod);
  ciz();
}

const GORUNUMLER = ['yazi', 'ikisi', 'kagit'];
function gorunumSec(gorunum) {
  const eski = durum.gorunum;
  durum.gorunum = gorunum;
  alan.dataset.gorunum = gorunum;
  basiliYap('button[data-gorunum]', (b) => b.dataset.gorunum === gorunum);
  depo.yaz('gorunum', gorunum);
  katmanlariHizala();
  if (eski === 'yazi' && gorunum !== 'yazi' && durum.belge) ciz();
}

function sekmeSec(sekme) {
  durum.sekme = sekme;
  basiliYap('[data-sekme]', (b) => b.dataset.sekme === sekme);
  kagit.hidden = sekme !== 'kagit';
  pano.hidden = sekme !== 'pano';
  oynat.hidden = sekme !== 'oynat';
  depo.yaz('sekme', sekme);
  if (durum.gorunum === 'yazi') gorunumSec('ikisi');
  if (durum.belge) ciz();
}

function surecAc(acik) {
  durum.surecAcik = acik;
  surecPaneli.hidden = !acik;
  alan.classList.toggle('surec-acik', acik);
  $('btnSurec').setAttribute('aria-pressed', String(acik));
  depo.yaz('surec', acik ? '1' : '0');
  if (acik && durum.belge) sureciCiz();
  katmanlariHizala();
}

function denetimSec(acik) {
  kaynak.spellcheck = acik;
  $('btnDenetim').setAttribute('aria-pressed', String(acik));
  depo.yaz('denetim', acik ? '1' : '0');
}

// ====================================================================
// Yardım
// ====================================================================

const KISAYOLLAR = [
  ['Ctrl+S / Ctrl+Shift+S', 'Kaydet / farklı kaydet'],
  ['Ctrl+O', 'Aç'],
  ['Ctrl+Z / Ctrl+Y', 'Geri al / yinele (pano ve alternatif değişiklikleri dahil)'],
  ['Ctrl+F / Ctrl+H', 'Bul / değiştir (Enter sonraki, Shift+Enter önceki, Ctrl+Enter hepsini değiştir)'],
  ['Ctrl+G', 'Satıra git'],
  ['Ctrl+B / Ctrl+I', 'Kalın / italik'],
  ['Ctrl+.', 'İmlecin üstündeki alternatifin menüsü'],
  ['Tab / Shift+Tab', 'Girinti (seçili satırların hepsi)'],
  ['Enter', 'Listeyi, görevi, alıntıyı sürdür'],
  ['Ctrl+E', 'Temiz / çalışma modu'],
  ['Ctrl+\\', 'Görünüm: yazı, ikisi, sağ'],
  ['Alt+1 / Alt+2 / Alt+3', 'Kâğıt / pano / oynat'],
  ['Ctrl+J', 'Süreç paneli'],
  ['Ctrl+P', 'Kâğıdı yazdır ya da PDF olarak kaydet'],
  ['Kâğıtta çift tıklama', 'O satıra git'],
  ['Pano: Alt+←/→', 'Seçili bölümü taşı'],
  ['Oynat: 1-9, Geri Al tuşu', 'Seçenek seç, geri dön'],
];

function yardimAc() {
  if (document.querySelector('.yardim')) return;
  const perde = document.createElement('div');
  perde.className = 'perde';
  const kutu = document.createElement('div');
  kutu.className = 'yardim';
  kutu.setAttribute('role', 'dialog');
  kutu.innerHTML =
    `<h2>Kısayollar</h2><table>${KISAYOLLAR.map(([k, a]) => `<tr><td>${kac(k)}</td><td>${kac(a)}</td></tr>`).join('')}</table>` +
    `<p>Mürekkep'in işaretleri için <a href="rehber.html" target="_blank">rehber</a>. ` +
    `Taslaklar her dosya için ayrı ayrı tarayıcıda saklanır; sayfa kapansa da kaybolmaz.</p>`;
  const kapat = () => { perde.remove(); kutu.remove(); };
  perde.addEventListener('click', kapat);
  document.body.append(perde, kutu);
  kutu.tabIndex = -1;
  kutu.focus();
  kutu.addEventListener('keydown', (e) => { if (e.key === 'Escape') kapat(); });
}

// ====================================================================
// Düğmeler ve kısayollar
// ====================================================================

document.querySelectorAll('[data-mod]').forEach((b) => b.addEventListener('click', () => modSec(b.dataset.mod)));
document.querySelectorAll('button[data-gorunum]').forEach((b) => b.addEventListener('click', () => gorunumSec(b.dataset.gorunum)));
document.querySelectorAll('[data-sekme]').forEach((b) => b.addEventListener('click', () => sekmeSec(b.dataset.sekme)));
$('btnSurec').addEventListener('click', () => surecAc(!durum.surecAcik));
$('btnDenetim').addEventListener('click', () => denetimSec(!kaynak.spellcheck));
$('btnYeni').addEventListener('click', yeniBelge);
$('btnAc').addEventListener('click', dosyaAc);
$('btnKlasor').addEventListener('click', klasorAc);
$('btnKaydet').addEventListener('click', () => kaydet());
$('btnJson').addEventListener('click', jsonIndir);
$('btnHtml').addEventListener('click', htmlIndir);
$('btnYazdir').addEventListener('click', yazdir);
$('btnYardim').addEventListener('click', yardimAc);
if (!window.showDirectoryPicker) $('btnKlasor').hidden = true;

document.addEventListener('keydown', (e) => {
  const ctrl = e.ctrlKey || e.metaKey;
  if (e.key === 'F1') { e.preventDefault(); yardimAc(); return; }
  if (e.key === 'Escape') { menuyuKapat(); kisiIpucunuKapat(); return; }
  if (e.altKey && !ctrl && ['1', '2', '3'].includes(e.key)) {
    e.preventDefault();
    sekmeSec(['kagit', 'pano', 'oynat'][Number(e.key) - 1]);
    return;
  }
  if (!ctrl || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 's') { e.preventDefault(); kaydet(e.shiftKey); }
  else if (k === 'o') { e.preventDefault(); dosyaAc(); }
  else if (k === 'e') { e.preventDefault(); modSec(durum.mod === 'temiz' ? 'calisma' : 'temiz'); }
  else if (k === 'f') { e.preventDefault(); bulAc('bul'); }
  else if (k === 'h') { e.preventDefault(); bulAc('degistir'); }
  else if (k === 'g') { e.preventDefault(); bulAc('git'); }
  else if (k === 'j') { e.preventDefault(); surecAc(!durum.surecAcik); }
  else if (k === 'p') { e.preventDefault(); yazdir(); }
  else if (e.key === '\\') { e.preventDefault(); gorunumSec(GORUNUMLER[(GORUNUMLER.indexOf(durum.gorunum) + 1) % 3]); }
});

// Genişlik değişince satır kırılmaları değişir; katmanlar aynı kırılır, sadece kaydırma hizalanır
window.addEventListener('resize', katmanlariHizala);

// ====================================================================
// Açılış
// ====================================================================

durum.mod = depo.oku('mod') === 'calisma' ? 'calisma' : 'temiz';
basiliYap('[data-mod]', (b) => b.dataset.mod === durum.mod);
durum.gorunum = GORUNUMLER.includes(depo.oku('gorunum')) ? depo.oku('gorunum') : 'ikisi';
alan.dataset.gorunum = durum.gorunum;
basiliYap('button[data-gorunum]', (b) => b.dataset.gorunum === durum.gorunum);
const kayitliSekme = depo.oku('sekme');
durum.sekme = ['kagit', 'pano', 'oynat'].includes(kayitliSekme) ? kayitliSekme : 'kagit';
basiliYap('[data-sekme]', (b) => b.dataset.sekme === durum.sekme);
kagit.hidden = durum.sekme !== 'kagit';
pano.hidden = durum.sekme !== 'pano';
oynat.hidden = durum.sekme !== 'oynat';
denetimSec(depo.oku('denetim') !== '0');
surecAc(depo.oku('surec') === '1');

oturumuGeriYukle(ORNEK);

// Yazı tipleri geç yüklenirse satır kırılmaları değişir; kaydırmayı yeniden hizala
if (document.fonts) document.fonts.ready.then(katmanlariHizala);
