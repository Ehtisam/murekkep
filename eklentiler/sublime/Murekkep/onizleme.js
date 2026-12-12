// Sublime önizlemesi: Mürekkep belgesi -> Sublime'ın kısıtlı HTML'i (minihtml).
//
// minihtml'de tablo, ruby, details, sup, pre ve MathML yok; CSS'i de sınırlı. Ama çizimin
// kendisi çekirdekte (Murekkep.html): modlar, dipnot numaraları, bayrak değerleri, kişi adları
// orada. Burada sadece minihtml'in gösteremediği düğümler başka çiziliyor (ayar.cizim, ayar.bloklar).
//
// Dil sunucusu (lsp.js) "murekkep/onizleme" isteğinde bunu çağırır:
//   ciz(belge, { mod, dosya, baglanti: { komut, gorunum }, metin }) -> html

'use strict';

const fs = require('fs');
const path = require('path');
const M = require('../../../murekkep.js');
const D = require('../../../dil.js');

const kac = M.kac;

// href tek tırnaklı yazılır; içindeki JSON'un çift tırnakları olduğu gibi kalır
const hrefKac = (s) => String(s).replace(/[&<>']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;' })[c]);

const RENKLER = {
  kırmızı: 'var(--redish)',
  turuncu: 'var(--orangish)',
  sarı: 'var(--yellowish)',
  yeşil: 'var(--greenish)',
  mavi: 'var(--bluish)',
  mor: 'var(--purplish)',
  gri: 'color(var(--foreground) alpha(0.55))',
};

const GOREV_ISARETI = { bekliyor: '☐', bitti: '☑', suruyor: '◐', iptal: '☒' };

function ciz(belge, ayar = {}) {
  const calisma = ayar.mod === 'calisma';
  const dizin = ayar.dosya ? path.dirname(ayar.dosya) : '';
  const bag = ayar.baglanti || {};
  const komut = (ad, args) => `subl:${ad} ${hrefKac(JSON.stringify(args))}`;
  // Tıklanınca eklentideki eylem komutunu çalıştıran bağlantı
  const eylem = (args, ic, sinif = '') =>
    `<a${sinif ? ` class="${sinif}"` : ''} href='${komut(bag.komut || 'murekkep_eylem', { gorunum: bag.gorunum || 0, ...args })}'>${ic}</a>`;
  const kodMetni = (s) => kac(s).replace(/ /g, '&nbsp;').replace(/\n/g, '<br>');

  // --- Satır içi ---
  const cizim = {
    vurgu: (d, a) => `<span class="vurgu">${a.satirIci(d.icerik)}</span>`,
    cizik: (d, a) => (calisma ? `<span class="cizik">${a.satirIci(d.icerik)}</span>` : ''),
    matematik: (d) => `<code>${kac(d.tex)}</code>`,
    baglanti: (d) => {
      if (d.dis) {
        const adres = /^www\./i.test(d.hedef) ? 'https://' + d.hedef : d.hedef;
        return /^(https?|mailto):/i.test(adres) ? `<a href='${komut('open_url', { url: adres })}'>${kac(d.yazi)}</a>` : kac(d.yazi);
      }
      return eylem({ eylem: 'not', hedef: d.hedef }, kac(d.yazi));
    },
    gorsel: (d) => {
      const tam = dizin && !/^[a-z][a-z0-9+.-]*:/i.test(d.kaynak) ? path.resolve(dizin, d.kaynak) : '';
      // minihtml SVG gösteremez; PNG, JPG ve GIF dosyadan okunur
      if (tam && /\.(png|jpe?g|gif)$/i.test(d.kaynak) && fs.existsSync(tam)) {
        return `<img src="file:///${kac(tam.replace(/\\/g, '/'))}" width="360">`;
      }
      return `<span class="soluk">[görsel: ${kac(d.aciklama || d.kaynak)}]</span>`;
    },
    etiket: (d) => `<span class="mavi">#${kac(d.ad)}</span>`,
    kisi: (d) => `<span class="mavi">@${kac(M.kisiGorunen(d.ad))}</span>`,
    dipnot: (d, a) => `<span class="mavi"><small>${a.dipnotEkle(d.icerik)}</small></span>`,
    renk: (d, a) => `<span style="color: ${RENKLER[d.renk]};">${a.satirIci(d.icerik)}</span>`,
    anlam: (d, a) => `${a.satirIci(d.icerik)} <span class="soluk">(${kac(d.anlam)})</span>`,
    alternatif: (d, a) => {
      const ilk = a.satirIci(d.secenekler[0]);
      if (!calisma) return ilk;
      return `<span class="alt">${ilk}</span><span class="soluk"> | ${d.secenekler.slice(1).map(a.satirIci).join(' | ')}</span>`;
    },
    bosluk: (d) => `<span class="bosluk">&nbsp;${calisma && d.ipucu ? kac(d.ipucu) : '&nbsp;&nbsp;&nbsp;&nbsp;'}&nbsp;</span>`,
    kenar: (d, a) => {
      if (!calisma) return '';
      const soru = d.cesit === 'soru';
      return ` <span class="${soru ? 'soru' : 'not'}">&nbsp;${soru ? '? ' : ''}${a.satirIci(d.icerik)}&nbsp;</span>`;
    },

    // --- Satırlar ---
    baslik: (d, a) => {
      const durum = calisma && d.durum ? ` <span class="rozet">${kac(d.durum)}</span>` : '';
      const ozet = calisma && d.ozet ? `<div class="kutu soluk"><div class="kutu-baslik">ÖZET</div>${a.bloklar(d.ozet)}</div>` : '';
      return `<h${d.seviye}>${eylem({ eylem: 'git', satir: d.satir }, a.satirIci(d.icerik), 'baslik')}${durum}</h${d.seviye}>${ozet}`;
    },
    liste: function liste(l, a, girinti = 0) {
      const bosluk = '&nbsp;'.repeat(girinti * 4);
      return l.ogeler
        .map((o, i) => {
          const isaret = l.cesit === 'gorev' ? GOREV_ISARETI[o.durum] : l.cesit === 'sirali' ? `${i + 1}.` : '•';
          const sinif = l.cesit === 'gorev' && o.durum === 'iptal' ? ' soluk' : '';
          const ic = o.satirlar.map(a.satirIci).join('<br>');
          const alt = o.alt.map((x) => liste(x, a, girinti + 1)).join('');
          return `<div class="madde${sinif}">${bosluk}<span class="soluk">${isaret}</span>&nbsp;${ic}</div>${alt}`;
        })
        .join('');
    },
    ayrac: () => '<p class="soluk">⁂</p>',
    alinti: (d, a) => `<div class="alinti">${d.satirlar.map(a.satirIci).join('<br>')}</div>`,
    replik: (d, a) => `<p><span class="konusan">${kac(M.kisiGorunen(d.kisi).toLocaleUpperCase('tr'))}</span>&nbsp;&nbsp;${a.satirIci(d.icerik)}</p>`,
    dusunce: (d, a) => `<p class="dusunce"><i>${a.satirIci(d.icerik)}</i></p>`,
    yon: (d, a) => `<p class="yon"><i>${a.satirIci(d.icerik)}</i></p>`,
    secimler: (d, a) =>
      d.ogeler
        .map((s) => {
          const hedef = calisma && s.hedef ? ` <span class="soluk">⇒ ${kac(s.hedef)}</span>` : '';
          const kosul = calisma ? s.kosullar.map((k) => ` <span class="kosul">?${k.degil ? '!' : ''}${kac(k.ad)}</span>`).join('') : '';
          return `<div class="secim"><span class="mavi">→</span> ${a.satirIci(s.icerik)}${hedef}${kosul}</div>`;
        })
        .join(''),
    bayrak: (d) => (calisma ? `<div class="soluk"><code>$${kac(d.ad)}${d.deger === null ? '' : ' = ' + kac(d.deger)}</code></div>` : ''),
    dipnotlar: (liste, a) => {
      const satirlar = [];
      for (let i = 0; i < liste.length; i++) satirlar.push(`<div><span class="mavi">${i + 1}</span>&nbsp;&nbsp;${a.satirIci(liste[i])}</div>`);
      return `<div class="dipnotlar">${satirlar.join('')}</div>`;
    },
  };

  // --- Bloklar ---
  const kutu = (sinif, baslik, ic) => `<div class="${sinif}">${baslik ? `<div class="kutu-baslik">${baslik}</div>` : ''}${ic}</div>`;
  const bloklar = {
    kod: (d) => `<div class="kod"><code>${kodMetni(d.metin)}</code></div>`,
    matematik: (d) => `<div class="kod"><code>${kodMetni(d.tex)}</code></div>`,
    // Tablo eş genişlikli yazıyla hizalanır
    tablo: (d) => {
      const satirlar = [d.baslik, ...d.satirlar].map((s) => s.map((h) => M.duzMetin(h, belge.meta).trim()));
      const genislik = [];
      for (const s of satirlar) s.forEach((h, i) => (genislik[i] = Math.max(genislik[i] || 0, [...h].length)));
      const metin = satirlar
        .map((s, si) => {
          const satir = s.map((h, i) => h + ' '.repeat(genislik[i] - [...h].length)).join('   ');
          return si === 0 ? `<b>${kodMetni(satir)}</b>` : kodMetni(satir);
        })
        .join('<br>');
      return `<div class="kod"><code>${metin}</code></div>`;
    },
    zaman: (d, ic, arg, a) =>
      `<div class="liste">${d.olaylar.map((o) => `<div class="madde"><span class="mavi">${a.satirIci(o.tarih)}</span>&nbsp;&nbsp;${a.satirIci(o.olay)}</div>`).join('')}</div>`,
    sütunlar: (d, ic, arg, a) => d.sutunlar.map((s) => a.bloklar(s)).join('<div class="sutun-ayrac"></div>'),
    sahne: (d, ic, arg) => {
      const ad = calisma && d.kimlik ? `<span class="mor">${kac(d.kimlik)}</span>&nbsp;&nbsp;` : '';
      return `<div class="sahne">${ad || arg ? `<div class="sahne-yer">${ad}${arg.toLocaleUpperCase('tr')}</div>` : ''}${ic}</div>`;
    },
    kişi: (d, ic) => {
      const alanlar = Object.entries(d.alanlar || {}).map(([k, v]) => `<span class="soluk">${kac(k)}:</span> ${kac(v)}`).join('<br>');
      return `<div class="kutu"><b>${kac(d.arg || '')}</b>${alanlar ? `<br>${alanlar}` : ''}${ic}</div>`;
    },
    gizli: (d, ic, arg) => kutu('kutu', `▸ ${arg || 'Gizli'}`, ic),
    not: (d, ic, arg) => kutu('kutu', arg, ic),
    uyarı: (d, ic, arg) => kutu('kutu uyari', arg, ic),
    çekmece: (d, ic) => kutu('kutu soluk', 'ÇEKMECE', ic),
    özet: (d, ic) => kutu('kutu soluk', 'ÖZET', ic),
  };

  const govde = M.html(belge, { mod: ayar.mod, cizim, bloklar })
    .replace(/^<article[^>]*>/, '')
    .replace(/<\/article>$/, '');

  // Üst çubuk: mod düğmeleri, sayılar, uyarılar
  const ist = M.istatistik(belge);
  const uyarilar = D.tanilar(belge, { dosya: ayar.dosya || '', dosyaVar: (y) => fs.existsSync(y) }, ayar.metin || '');
  const dugme = (mod, ad) => eylem({ eylem: 'mod', mod }, ad, `dugme${(mod === 'calisma') === calisma ? ' secili' : ''}`);
  // Bölüm dosyasında: bölümün kelimesi ve kitabın hedefe göre durumu ayrı ayrı
  const kitap = belge.kok ? M.istatistik(belge.kok) : null;
  const sayilar = kitap
    ? [`${ist.kelime} kelime`, `kitap ${kitap.kelime}${kitap.hedef ? ' / ' + kitap.hedef : ''}`]
    : [ist.hedef ? `${ist.kelime} / ${ist.hedef} kelime` : `${ist.kelime} kelime`];
  if (ist.sorular) sayilar.push(`<span class="kirmizi">${ist.sorular} soru</span>`);
  if (ist.bosluklar) sayilar.push(`<span class="kirmizi">${ist.bosluklar} boşluk</span>`);
  if (ist.notlar) sayilar.push(`${ist.notlar} not`);
  let ust =
    `<div class="cubuk">${dugme('temiz', 'Temiz')} ${dugme('calisma', 'Çalışma')}&nbsp;&nbsp;&nbsp;` +
    `${eylem({ eylem: 'tarayici' }, 'Tarayıcıda aç')}&nbsp;&nbsp;&nbsp;<span class="soluk">${sayilar.join(' · ')}</span></div>`;
  if (uyarilar.length) {
    ust += `<div class="uyarilar">${uyarilar
      .map((u) => `<div${u.derece === 'bilgi' ? ' class="soluk"' : ''}>${eylem({ eylem: 'git', satir: u.satir }, `satır ${u.satir}`)}&nbsp;&nbsp;${kac(u.mesaj)}</div>`)
      .join('')}</div>`;
  }
  return `<html><style>${STIL}</style><body>${ust}${govde}</body></html>`;
}

const STIL = `
body { padding: 0.8rem 1.6rem 3rem; font-size: 1.05rem; }
h1, h2, h3, h4, h5, h6 { margin: 1.1rem 0 0.4rem; }
h1 { font-size: 1.7rem; } h2 { font-size: 1.35rem; } h3 { font-size: 1.15rem; } h4, h5, h6 { font-size: 1.05rem; }
p { margin: 0.5rem 0; }
a { color: var(--bluish); text-decoration: none; }
a.baslik { color: var(--foreground); }
code { font-size: 0.95rem; }
.soluk { color: color(var(--foreground) alpha(0.55)); }
.kirmizi, .mrk-eksik { color: var(--redish); }
.mavi { color: var(--bluish); }
.mor { color: var(--purplish); }
.vurgu { background-color: color(var(--yellowish) alpha(0.3)); }
.alt { color: var(--bluish); }
.cizik { color: color(var(--foreground) alpha(0.45)); font-style: italic; }
.not { background-color: color(var(--yellowish) alpha(0.25)); border-radius: 3px; font-size: 0.85rem; }
.soru, .bosluk { background-color: color(var(--redish) alpha(0.2)); color: var(--redish); border-radius: 3px; font-size: 0.85rem; }
.kosul { color: var(--redish); font-size: 0.9rem; }
.rozet { color: color(var(--foreground) alpha(0.55)); font-size: 0.7rem; }
.cubuk { padding: 0.4rem 0 0.6rem; margin-bottom: 0.6rem; border-bottom: 1px solid color(var(--foreground) alpha(0.12)); font-size: 0.9rem; }
.dugme { color: var(--foreground); padding: 0.15rem 0.6rem; border-radius: 3px; border: 1px solid color(var(--foreground) alpha(0.2)); }
.secili { background-color: var(--foreground); color: var(--background); }
.uyarilar { background-color: color(var(--redish) alpha(0.12)); border-radius: 4px; padding: 0.5rem 0.8rem; margin-bottom: 0.8rem; font-size: 0.9rem; }
.alinti { color: color(var(--foreground) alpha(0.65)); font-style: italic; padding-left: 1rem; border-left: 2px solid color(var(--foreground) alpha(0.2)); margin: 0.6rem 0; }
.liste { margin: 0.5rem 0; }
.madde { margin: 0.15rem 0; }
.konusan { font-weight: bold; font-size: 0.85rem; color: var(--cyanish); }
.dusunce { color: color(var(--foreground) alpha(0.6)); padding-left: 1.4rem; }
.yon { color: color(var(--foreground) alpha(0.6)); padding-left: 3rem; }
.secim { margin: 0.25rem 0; }
.sahne { margin: 1rem 0; padding: 0.4rem 0; border-top: 1px solid color(var(--foreground) alpha(0.12)); border-bottom: 1px solid color(var(--foreground) alpha(0.12)); }
.sahne-yer { color: color(var(--foreground) alpha(0.55)); font-size: 0.8rem; margin: 0.3rem 0 0.5rem; }
.kutu, .mrk-blok { background-color: color(var(--background) blend(var(--foreground) 93%)); border-radius: 4px; padding: 0.6rem 0.9rem; margin: 0.7rem 0; }
.uyari { background-color: color(var(--redish) alpha(0.15)); }
.kutu-baslik, .mrk-blok-baslik { color: color(var(--foreground) alpha(0.55)); font-size: 0.8rem; margin-bottom: 0.3rem; }
.kod { background-color: color(var(--background) blend(var(--foreground) 93%)); border-radius: 4px; padding: 0.6rem 0.9rem; margin: 0.7rem 0; }
.sutun-ayrac { margin: 0.4rem 0; border-top: 1px dashed color(var(--foreground) alpha(0.15)); }
.dipnotlar { margin-top: 2rem; padding-top: 0.6rem; border-top: 1px solid color(var(--foreground) alpha(0.12)); font-size: 0.9rem; color: color(var(--foreground) alpha(0.7)); }
.mrk-dahil-hata { color: var(--redish); }
`;

module.exports = { ciz };
