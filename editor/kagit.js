// Kâğıt: önizleme. Yazıyla birlikte kayar; çift tıklayınca o satıra gider.
// Alternatife tıklayınca seçme menüsü, karakter adının üstüne gelince kart çıkar.

'use strict';

let kagitSatirlari = []; // kâğıttaki [data-satir] elemanları, kaydırma eşlemesi için

function htmlAyar(ek = {}) {
  // Bölüm dosyasında {$ad} değerleri kitabın meta'sından
  const meta = durum.bakis ? durum.bakis.meta : undefined;
  return { mod: durum.mod, matematik, icBaglanti: (h) => '#' + h, gorsel: gorselAdresi, meta, ...ek };
}

function kagidiCiz() {
  if (!durum.belge) return;
  const kaydirma = kagit.scrollTop;
  kagit.innerHTML = Murekkep.html(durum.belge, htmlAyar({ konum: true }));
  kagitSatirlari = [...kagit.querySelectorAll('[data-satir]')];
  kagit.scrollTop = kaydirma;
}

// Editördeki tepe satırına göre kâğıdı kaydırır. Aradaki satırlar için iki eleman arasında oranlanır.
function kagidiEsle() {
  if (durum.gorunum !== 'ikisi' || durum.sekme !== 'kagit' || !kagitSatirlari.length) return;
  if (kaynak.scrollTop < 4) { kagit.scrollTop = 0; return; }
  const n = ustSatir();
  let i = 0;
  while (i + 1 < kagitSatirlari.length && Number(kagitSatirlari[i + 1].dataset.satir) <= n) i++;
  const el = kagitSatirlari[i];
  const s1 = Number(el.dataset.satir);
  const sonraki = kagitSatirlari[i + 1];
  let hedef = el.offsetTop;
  if (sonraki && n > s1) {
    const s2 = Number(sonraki.dataset.satir);
    hedef += ((n - s1) / (s2 - s1)) * (sonraki.offsetTop - el.offsetTop);
  }
  kagit.scrollTop = hedef - 40;
}

// ====================================================================
// Tıklama: alternatif, bağlantı; çift tıklama: kaynağa git
// ====================================================================

kagit.addEventListener('click', async (e) => {
  const alt = e.target.closest('.mrk-alt');
  if (alt) {
    e.preventDefault();
    const d = durum.alternatifler.get(Number(alt.dataset.altNo));
    if (d) alternatifMenusu(alt.getBoundingClientRect(), d.altNo);
    else bildir('Bu alternatif dahil edilen bir dosyada');
    return;
  }
  const a = e.target.closest('a');
  if (!a) return;
  if (a.classList.contains('mrk-dis')) {
    e.preventDefault();
    window.open(a.href, '_blank', 'noopener');
  } else if (a.classList.contains('mrk-ic')) {
    e.preventDefault();
    const yol = notuBul(a.dataset.hedef);
    if (yol) await klasordenAc(yol);
    else bildir(durum.klasor ? `"${a.dataset.hedef}" klasörde yok` : 'Notlar arası geçiş için klasör aç');
  } else if (a.getAttribute('href').startsWith('#')) {
    // Dipnot ve dipnottan dönüş: kâğıdın içinde kaydır
    e.preventDefault();
    const hedef = kagit.querySelector(a.getAttribute('href').replace(/^#(.+)$/, '[id="$1"]'));
    if (hedef) hedef.scrollIntoView({ block: 'center' });
  }
});

kagit.addEventListener('dblclick', (e) => {
  if (e.target.closest('a, .mrk-alt, [data-dosya]')) return;
  const el = e.target.closest('[data-satir]');
  if (el) satiraGit(Number(el.dataset.satir));
});

// ====================================================================
// Alternatif menüsü: seçeneği öne al ya da kesinleştir
// ====================================================================

let acikMenu = null;

function menuyuKapat() {
  if (acikMenu) acikMenu.remove();
  acikMenu = null;
}

function alternatifMenusu(r, altNo) {
  menuyuKapat();
  const d = durum.alternatifler.get(altNo);
  if (!d) return;
  const menu = document.createElement('div');
  menu.className = 'menu';
  menu.setAttribute('role', 'menu');
  menu.innerHTML =
    `<div class="menu-baslik">Alternatifler · satır ${d.satir} · ↑↓ Enter</div>` +
    d.hamSecenekler
      .map(
        (s, i) =>
          `<div class="menu-satir"><button class="secenek${i === 0 ? ' secili' : ''}" data-i="${i}" title="Varsayılan yap">${kac(s)}</button>` +
          `<button class="kesinlestir" data-kesin="${i}" title="Diğerlerini sil, sadece bunu bırak">kesinleştir</button></div>`
      )
      .join('');

  menu.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.i !== undefined) alternatifiUygula(altNo, Number(b.dataset.i), false);
    else alternatifiUygula(altNo, Number(b.dataset.kesin), true);
    menuyuKapat();
  });
  menu.addEventListener('keydown', (e) => {
    const dugmeler = [...menu.querySelectorAll('button')];
    const i = dugmeler.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const satirda = 2;
      const j = (i + (e.key === 'ArrowDown' ? satirda : -satirda) + dugmeler.length) % dugmeler.length;
      dugmeler[j].focus();
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      dugmeler[i ^ 1].focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      menuyuKapat();
      kaynak.focus();
    }
  });

  document.body.appendChild(menu);
  konumla(menu, r);
  acikMenu = menu;
  menu.querySelector('button').focus();
}

// Seçeneği öne alır ya da (kesin ise) süslü parantezi kaldırıp sadece onu bırakır.
// Ağaç kaynaktaki yerini bildiği için doğrudan o aralık değişir.
function alternatifiUygula(altNo, i, kesin) {
  const d = guncelBelge() && durum.alternatifler.get(altNo);
  if (!d) { bildir('Alternatif bulunamadı'); return; }
  const yeni = kesin
    ? d.hamSecenekler[i]
    : `{${[d.hamSecenekler[i], ...d.hamSecenekler.filter((_, k) => k !== i)].join(' | ')}}`;
  metniDegistir(d.ara[0], d.ara[1], yeni, [d.ara[0], d.ara[0] + yeni.length]);
}

// Ctrl+. : imlecin üstündeki alternatif için menü
function imlectekiAlternatif() {
  guncelBelge();
  const imlec = kaynak.selectionStart;
  for (const d of durum.alternatifler.values()) {
    if (d.ara[0] <= imlec && imlec <= d.ara[1]) {
      const n = d.satir;
      const el = vurgu.children[n - 1];
      alternatifMenusu(el ? el.getBoundingClientRect() : kaynak.getBoundingClientRect(), d.altNo);
      return;
    }
  }
  bildir('İmleç bir alternatifin üstünde değil');
}

document.addEventListener('mousedown', (e) => {
  if (acikMenu && !acikMenu.contains(e.target)) menuyuKapat();
});

// ====================================================================
// Karakter kartı: @Ece ya da replikteki adın üstüne gelince
// ====================================================================

let kisiIpucu = null;
function kisiIpucunuKapat() {
  if (kisiIpucu) kisiIpucu.remove();
  kisiIpucu = null;
}
for (const yuzey of [kagit, oynat]) {
  yuzey.addEventListener('mouseover', (e) => {
    const el = e.target.closest('[data-kisi]');
    if (!el || el.tagName === 'ASIDE') return;
    const kart = durum.kisiKartlari.get(el.dataset.kisi);
    if (!kart) return;
    kisiIpucunuKapat();
    kisiIpucu = document.createElement('div');
    kisiIpucu.className = 'kisi-ipucu';
    kisiIpucu.innerHTML = Murekkep.html({ meta: durum.belge.meta, cocuklar: [kart] }, htmlAyar({ mod: 'temiz' }));
    document.body.appendChild(kisiIpucu);
    konumla(kisiIpucu, el.getBoundingClientRect());
  });
  yuzey.addEventListener('mouseout', (e) => {
    if (e.target.closest('[data-kisi]')) kisiIpucunuKapat();
  });
}
