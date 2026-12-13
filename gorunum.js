// Mürekkep'in varsayılan görünümü: lacivert mürekkep, kırık beyaz kâğıt.
//
// Stil bir .css dosyasında değil burada durur: çift tıklayıp açılan editör bir .css dosyasının
// içini okuyamaz ama bir .js dosyasını yükleyebilir. Böylece editörün indirdiği HTML, komut
// satırının ürettiği HTML, EPUB ve Obsidian aynı stili kullanır; stil tek bir yerde değişir.
//
// Dört parça var: renkler (açık tema), koyu (koyu tema), sayfa (tek başına açılan sayfanın
// gövdesi) ve belge (.mrk ile başlayan her şey). tam: dördü birlikte.
// Tarayıcıda yüklenince <head>'e kendiliğinden eklenir; window.MurekkepGorunum.tam metni de olur.
// İnternet gerekmez: Literata ve JetBrains Mono kuruluysa onlar, değilse Georgia ve Consolas.

(function (kok, fabrika) {
  const gorunum = fabrika();
  if (typeof module === 'object' && module.exports) {
    module.exports = gorunum;
    return;
  }
  kok.MurekkepGorunum = gorunum;
  if (typeof document !== 'undefined' && !document.getElementById('murekkep-gorunum')) {
    const stil = document.createElement('style');
    stil.id = 'murekkep-gorunum';
    stil.textContent = gorunum.tam;
    // En başa: sayfanın kendi stilleri bunu ezebilsin
    (document.head || document.documentElement).prepend(stil);
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const renkler = String.raw`
:root {
  --kagit: #f6f4ee;
  --murekkep: #1d2433;
  --soluk: #6b7080;
  --cizgi: #d9d5ca;
  --lacivert: #2a4a8a;
  --not: #f2e3a6;
  --not-yazi: #5c4a0a;
  --soru: #f3cfc4;
  --soru-yazi: #7a2412;
  --kutu: #ece8dd;
  --r-kirmizi: #b3261e;
  --r-turuncu: #b85c00;
  --r-sari: #8a6d00;
  --r-yesil: #2e7d32;
  --r-mavi: #1f5fbf;
  --r-mor: #7b3fa0;
  --r-gri: #6b7080;
  --yazi: "Literata", "Georgia", "Times New Roman", serif;
  --kod: "JetBrains Mono", "Consolas", monospace;
}
`;

  const koyu = String.raw`
@media (prefers-color-scheme: dark) {
  :root {
    --kagit: #14171f;
    --murekkep: #e3e1da;
    --soluk: #8b8f9c;
    --cizgi: #2c313d;
    --lacivert: #8fb0f0;
    --not: #4a3f14;
    --not-yazi: #f2e3a6;
    --soru: #4d2219;
    --soru-yazi: #f3cfc4;
    --kutu: #1d212b;
    --r-kirmizi: #f28b82;
    --r-turuncu: #f6ae6b;
    --r-sari: #e8d06a;
    --r-yesil: #81c995;
    --r-mavi: #8ab4f8;
    --r-mor: #d7aefb;
    --r-gri: #9aa0ab;
    color-scheme: dark;
  }
}
`;

  const sayfa = String.raw`
body {
  background: var(--kagit);
  color: var(--murekkep);
  margin: 0;
  padding: 3rem 1rem;
}
`;

  const belge = String.raw`
.mrk {
  max-width: 40rem;
  margin: 0 auto;
  font-family: var(--yazi);
  font-size: 1.125rem;
  line-height: 1.7;
}

.mrk h1, .mrk h2, .mrk h3, .mrk h4, .mrk h5, .mrk h6 {
  line-height: 1.25;
  text-wrap: balance;
  margin: 2em 0 0.6em;
}
.mrk h1 { font-size: 2.2rem; margin-top: 0; }
.mrk h2 { font-size: 1.5rem; }
.mrk h3 { font-size: 1.2rem; }

.mrk a { color: var(--lacivert); }
.mrk code, .mrk pre { font-family: var(--kod); font-size: 0.85em; font-variant-ligatures: none; }
.mrk code { background: var(--kutu); padding: 0.1em 0.3em; border-radius: 3px; }
.mrk pre { background: var(--kutu); padding: 1em; overflow-x: auto; line-height: 1.5; }
.mrk pre code { background: none; padding: 0; }
.mrk mark { background: var(--not); color: inherit; padding: 0 0.15em; }
.mrk hr { border: 0; text-align: center; margin: 2.5em 0; }
.mrk hr::after { content: "⁂"; color: var(--soluk); }
.mrk blockquote { margin: 1.5em 0; padding-left: 1.2em; border-left: 2px solid var(--cizgi); color: var(--soluk); font-style: italic; }
.mrk img { max-width: 100%; }

.mrk-etiket, .mrk-kisi { color: var(--lacivert); font-size: 0.9em; }
.mrk-eksik { color: var(--soru-yazi); background: var(--soru); font-family: var(--kod); font-size: 0.8em; padding: 0 0.3em; }

/* Görevler */
.mrk-gorevler { list-style: none; padding-left: 0.2em; }
.mrk-gorevler .mrk-gorevler { padding-left: 1.4em; }
.mrk-kutu { display: inline-block; width: 0.8em; height: 0.8em; border: 1.5px solid var(--soluk); border-radius: 2px; margin-right: 0.6em; vertical-align: -0.05em; }
.mrk-gorev-bitti > .mrk-kutu { background: var(--murekkep); border-color: var(--murekkep); }
.mrk-gorev-suruyor > .mrk-kutu { background: linear-gradient(135deg, var(--murekkep) 50%, transparent 50%); }
.mrk-gorev-iptal { color: var(--soluk); text-decoration: line-through; }

/* Diyalog */
.mrk-replik { margin: 0.4em 0; }
.mrk-konusan { font-variant: small-caps; letter-spacing: 0.05em; font-weight: 600; margin-right: 0.3em; }
.mrk-dusunce { font-style: italic; color: var(--soluk); margin: 0.4em 0 0.4em 1.5em; }
.mrk-yon { font-style: italic; color: var(--soluk); text-align: center; margin: 1em 0; }
.mrk-secimler { list-style: none; padding-left: 0; }
.mrk-secimler li::before { content: "→ "; color: var(--lacivert); }
.mrk-hedef { font-family: var(--kod); font-size: 0.75em; color: var(--soluk); }
.mrk-hedef::before { content: "⇒ "; }

/* Bloklar */
.mrk-sahne { border-top: 1px solid var(--cizgi); border-bottom: 1px solid var(--cizgi); padding: 1em 0; margin: 2em 0; }
.mrk-sahne-yer { font-size: 0.75em; text-transform: uppercase; letter-spacing: 0.12em; color: var(--soluk); margin-bottom: 0.8em; }
.mrk-blok { background: var(--kutu); padding: 0.8em 1.1em; margin: 1.5em 0; border-radius: 4px; }
.mrk-blok > :first-child { margin-top: 0; }
.mrk-blok > :last-child { margin-bottom: 0; }
.mrk-blok-uyarı { background: var(--soru); color: var(--soru-yazi); }
.mrk-blok-baslik { font-size: 0.75em; text-transform: uppercase; letter-spacing: 0.1em; color: var(--soluk); }
.mrk-gizli { margin: 1.5em 0; }
.mrk-gizli summary { cursor: pointer; color: var(--lacivert); }
.mrk-tablo { overflow-x: auto; margin: 1.5em 0; }
.mrk table { border-collapse: collapse; font-size: 0.9em; }
.mrk th, .mrk td { text-align: left; padding: 0.35em 1em 0.35em 0; border-bottom: 1px solid var(--cizgi); vertical-align: top; }
.mrk-dipnotlar { font-size: 0.85em; color: var(--soluk); border-top: 1px solid var(--cizgi); margin-top: 3em; padding-top: 1em; }

/* Yazma süreci */
.mrk-bosluk { display: inline-block; min-width: 2.5em; border-bottom: 1.5px dashed var(--soru-yazi); color: var(--soru-yazi); font-size: 0.8em; text-align: center; line-height: 1.3; }
.mrk-cizik { color: var(--soluk); text-decoration-color: var(--soru-yazi); }
.mrk-alt-secili { border-bottom: 1px dotted var(--lacivert); }
.mrk-alt-diger { font-size: 0.75em; color: var(--soluk); margin-left: 0.3em; }
.mrk-alt-secenek::before { content: "| "; }
.mrk-kenar { display: inline-block; font-family: system-ui, sans-serif; font-size: 0.72em; line-height: 1.4; padding: 0.1em 0.5em; border-radius: 3px; margin-left: 0.5em; background: var(--not); color: var(--not-yazi); }
.mrk-kenar-soru { background: var(--soru); color: var(--soru-yazi); }
.mrk-kenar-soru::before { content: "? "; font-weight: 700; }
.mrk-cekmece { background: transparent; border: 1.5px dashed var(--cizgi); color: var(--soluk); }
.mrk-ozet { font-style: italic; color: var(--soluk); font-size: 0.92em; margin: -0.3em 0 1.2em; }
.mrk-ozet > :first-child::before { content: "özet · "; font-style: normal; font-family: system-ui, sans-serif; font-size: 0.75em; text-transform: uppercase; letter-spacing: 0.08em; }
.mrk-ozet p { margin: 0; }
.mrk-bayrak { margin: 0.3em 0; }
.mrk-bayrak code { color: var(--soluk); font-size: 0.75em; }
.mrk-kosul { font-family: var(--kod); font-size: 0.75em; color: var(--soru-yazi); }
.mrk-sahne-adi { font-family: var(--kod); text-transform: none; letter-spacing: 0; color: var(--lacivert); margin-right: 0.8em; }

/* Renkler, anlam notu, matematik */
.mrk-renk-kırmızı { color: var(--r-kirmizi); }
.mrk-renk-turuncu { color: var(--r-turuncu); }
.mrk-renk-sarı { color: var(--r-sari); }
.mrk-renk-yeşil { color: var(--r-yesil); }
.mrk-renk-mavi { color: var(--r-mavi); }
.mrk-renk-mor { color: var(--r-mor); }
.mrk-renk-gri { color: var(--r-gri); }
.mrk-anlam { ruby-align: center; }
.mrk-anlam rt { font-family: system-ui, sans-serif; font-size: max(0.5em, 10px); color: var(--soluk); letter-spacing: 0.02em; white-space: nowrap; }
.mrk-matematik-blok { margin: 1.4em 0; overflow-x: auto; text-align: center; }
.mrk-matematik-blok math { font-size: 1.15em; }
.mrk-matematik-cig { color: var(--soluk); }

/* Karakter kartı */
.mrk-kisi-karti { border: 1px solid var(--cizgi); border-radius: 6px; padding: 0.9em 1.1em; margin: 1.5em 0; font-size: 0.95em; }
.mrk-kisi-adi { font-variant: small-caps; letter-spacing: 0.05em; font-weight: 600; font-size: 1.1em; margin-bottom: 0.4em; }
.mrk-kisi-karti dl { display: grid; grid-template-columns: max-content 1fr; gap: 0.15em 1em; margin: 0 0 0.6em; font-size: 0.9em; }
.mrk-kisi-karti dt { color: var(--soluk); }
.mrk-kisi-karti dd { margin: 0; }
.mrk-kisi-karti > p:last-child { margin-bottom: 0; }

/* Zaman çizelgesi */
.mrk-zaman { list-style: none; padding: 0; margin: 1.5em 0; border-left: 1.5px solid var(--cizgi); }
.mrk-zaman li { position: relative; display: grid; grid-template-columns: minmax(4em, max-content) 1fr; gap: 1em; padding: 0.25em 0 0.25em 1.2em; }
.mrk-zaman li::before { content: ""; position: absolute; left: -5px; top: 0.85em; width: 8px; height: 8px; border-radius: 50%; background: var(--kagit); border: 1.5px solid var(--lacivert); }
.mrk-zaman-tarih { font-variant-numeric: tabular-nums; color: var(--lacivert); font-size: 0.9em; padding-top: 0.1em; }

/* Sütunlar */
.mrk-sutunlar { display: grid; grid-template-columns: repeat(var(--sutun, 2), minmax(0, 1fr)); gap: 2em; margin: 1.5em 0; }
.mrk-sutun > :first-child { margin-top: 0; }
@media (max-width: 600px) { .mrk-sutunlar { grid-template-columns: minmax(0, 1fr); gap: 0.5em; } }

.mrk-dahil-hata { font-family: var(--kod); font-size: 0.8em; color: var(--soru-yazi); background: var(--soru); padding: 0.4em 0.8em; border-radius: 4px; margin: 1em 0; }

.mrk-durum { font-family: system-ui, sans-serif; font-size: max(0.4em, 11px); font-weight: 500; vertical-align: middle; text-transform: uppercase; letter-spacing: 0.1em; padding: 0.2em 0.6em; border: 1px solid currentColor; border-radius: 99px; color: var(--soluk); }

/* Baskı ve PDF: beyaz kâğıt, siyah mürekkep, bağlantı renksiz, başlıklar sayfa sonunda kalmaz */
@media print {
  :root { --kagit: #fff; --murekkep: #000; --soluk: #444; --lacivert: #000; --kutu: #f2f2f2; color-scheme: light; }
  @page { margin: 2.2cm 2cm; }
  body { padding: 0; background: #fff; }
  .mrk { max-width: none; font-size: 11.5pt; }
  .mrk a { color: inherit; text-decoration: none; }
  .mrk h1, .mrk h2, .mrk h3, .mrk h4 { break-after: avoid; }
  .mrk p, .mrk li, .mrk blockquote, .mrk-replik { orphans: 3; widows: 3; }
  .mrk pre, .mrk table, .mrk-kisi-karti, .mrk-blok, .mrk-matematik-blok { break-inside: avoid; }
  .mrk details > :not(summary) { display: block; }
}
`;

  return { renkler, koyu, sayfa, belge, tam: [renkler, koyu, sayfa, belge].join('\n') };
});
