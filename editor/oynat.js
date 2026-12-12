// Oynat: sahneleri etkileşimli hikâye gibi oynatır.
//
// Kurallar çekirdekte (Murekkep.oyun); oyun motorları da aynılarını kullanır.
// Burada sadece yapılan seçimlerin listesi tutulur. Belge değişince oyun baştan kurulup
// aynı seçimler yeniden yapılır; böylece metinde yapılan değişiklik hemen görünür.

'use strict';

// adimlar: { tur: 'sec', no } ya da { tur: 'git', sahne } — baştan bu sırayla oynanır
let oyunAdimlari = [];

// Bölüm dosyasındaysak kitabın bütünü oynatılır; sahneler başka bölümlere de gidebilir
const oyunBelgesi = () => (durum.bakis ? durum.bakis.kok : durum.belge);
// Sahne bu dosyada mı? (kaynakta gösterilebilir mi)
const buDosyada = (s) => (durum.bakis ? !!s.dosya && s.dosya.toLowerCase() === durum.bakis.odak.toLowerCase() : !s.dosya);

function oyunuSifirla() {
  oyunAdimlari = [];
}

// Oyunu kurar, adımları sırayla uygular. Döndürür: oyun ve görülen sahnelerin dökümü.
function oyunuKur() {
  const o = Murekkep.oyun(oyunBelgesi());
  const dokum = [];
  const kaydet = (secilen) => {
    if (dokum.length) dokum[dokum.length - 1].secilen = secilen;
    if (o.sahne) dokum.push({ sahne: o.sahne, html: o.html(htmlAyar({ mod: 'temiz', dipnotlar: false })), secilen: null });
  };
  kaydet(null);
  const gecerli = [];
  for (const adim of oyunAdimlari) {
    if (adim.tur === 'sec') {
      const s = o.secenekler().find((x) => x.no === adim.no);
      if (!s || !o.sec(adim.no)) break; // metin değişmiş, bu seçim artık yok
      kaydet(s.metin);
    } else if (adim.tur === 'git') {
      const no = o.hikaye.sahneler.findIndex((x) => (x.kimlik || String(x.no)) === adim.sahne);
      if (no === -1) break;
      o.git(no);
      kaydet(null);
    }
    gecerli.push(adim);
  }
  oyunAdimlari = gecerli;
  return { o, dokum };
}

function oynatCiz() {
  if (!durum.belge) return;
  const h = Murekkep.hikaye(oyunBelgesi());
  if (!h.sahneler.length) {
    oynat.innerHTML = `<div class="oynat-bos">Oynatmak için sahne yaz:<br><code>::sahne liman: gece, liman</code><br><br>Seçenekler <code>-&gt; Kaç =&gt; kacis</code> ile başka bir sahneye gider. Hedefi olmayan seçenek sıradaki sahneye gider.</div>`;
    return;
  }
  const { o, dokum } = oyunuKur();
  const sahneAdi = (s) => s.kimlik || `${s.no + 1}. sahne`;
  const secim = h.sahneler
    .map((s) => `<option value="${kac(s.kimlik || String(s.no))}"${o.sahne && o.sahne.no === s.no ? ' selected' : ''}>${kac(sahneAdi(s))}</option>`)
    .join('');

  // Meta'dan farklı olan bayraklar
  const bayraklar = Object.entries(o.bayraklar)
    .filter(([k, v]) => !(k in durum.belge.meta) || v !== durum.belge.meta[k])
    .map(([k, v]) => `<span><b>$${kac(k)}</b>${v === '' ? '' : ' = ' + kac(v)}</span>`)
    .join('');

  const secenekler = o.secenekler();
  const govde = dokum
    .map((g, i) => {
      const son = i === dokum.length - 1;
      const tarif = g.sahne.tarif ? kac(g.sahne.tarif) : '';
      const git = !buDosyada(g.sahne)
        ? `<span title="${kac(g.sahne.dosya)}">${kac(sahneAdi(g.sahne))}</span>`
        : `<button data-kaynak="${g.sahne.satir}" title="Kaynakta göster">${kac(sahneAdi(g.sahne))}</button>`;
      const ust = `<header class="mrk-sahne-yer">${git} ${tarif}</header>`;
      const secilen = g.secilen ? `<p class="oynat-secilen">${kac(g.secilen)}</p>` : '';
      const liste = son && secenekler.length
        ? `<ul class="oynat-secimler">${secenekler.map((s, k) => `<li><button data-secenek="${s.no}"><span class="kisayol">${k + 1}</span>${kac(s.metin)}</button></li>`).join('')}</ul>`
        : '';
      return `<section class="oynat-sahne mrk-sahne${son ? '' : ' gecmis'}">${ust}${g.html.replace(/^<article[^>]*>|<\/article>$/g, '')}${secilen}${liste}</section>`;
    })
    .join('');
  const sonu = o.bitti ? '<p class="oynat-son">Son.</p>' : '';

  oynat.innerHTML =
    `<div class="oynat-cubuk"><button id="oyunBastan" title="Baştan başla">Baştan</button>` +
    `<button id="oyunGeri" title="Son seçimi geri al"${oyunAdimlari.length ? '' : ' disabled'}>Geri</button>` +
    `<label>Sahneye git <select id="oyunSahne">${secim}</select></label></div>` +
    (bayraklar ? `<div class="bayraklar">${bayraklar}</div>` : '') +
    `<div class="mrk">${govde}${sonu}</div>`;
}

function secenekSec(no) {
  oyunAdimlari.push({ tur: 'sec', no });
  oynatCiz();
  oynat.scrollTop = oynat.scrollHeight;
  const ilk = oynat.querySelector('[data-secenek]');
  if (ilk) ilk.focus({ preventScroll: true });
}

oynat.addEventListener('click', (e) => {
  const b = e.target.closest('[data-secenek]');
  if (b) { secenekSec(Number(b.dataset.secenek)); return; }
  const k = e.target.closest('[data-kaynak]');
  if (k) { satiraGit(Number(k.dataset.kaynak)); return; }
  if (e.target.id === 'oyunBastan') { oyunuSifirla(); oynatCiz(); }
  else if (e.target.id === 'oyunGeri') { oyunAdimlari.pop(); oynatCiz(); }
});
oynat.addEventListener('change', (e) => {
  if (e.target.id === 'oyunSahne') {
    oyunAdimlari.push({ tur: 'git', sahne: e.target.value });
    oynatCiz();
    oynat.scrollTop = oynat.scrollHeight;
  }
});
// Rakamla seçim: 1, 2, 3...
oynat.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
  const n = Number(e.key);
  if (n >= 1 && n <= 9) {
    const dugme = oynat.querySelectorAll('[data-secenek]')[n - 1];
    if (dugme) { e.preventDefault(); secenekSec(Number(dugme.dataset.secenek)); }
  } else if (e.key === 'Backspace' && oyunAdimlari.length) {
    e.preventDefault();
    oyunAdimlari.pop();
    oynatCiz();
  }
});
