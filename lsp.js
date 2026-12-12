#!/usr/bin/env node
// Mürekkep dil sunucusu (Language Server Protocol).
//
// Editörler (Sublime, VS Code, Neovim...) bununla standart dil sunucusu protokolüyle konuşur:
// uyarılar, başlık ve sahne listesi, tanıma gitme, tamamlama, üstüne gelince bilgi, katlama
// ve renklendirme. Bütün dil bilgisi dil.js'te; burası sadece protokolün çevirmeni.
// Dış paket gerekmez.
//
// Çalıştırma: node lsp.js --stdio
//
// Protokolde mesajlar "Content-Length: N\r\n\r\n{json}" biçiminde gelir ve gider.
// Satır ve sütunlar 0'dan başlar; sütunlar UTF-16 birimidir (JavaScript dizgileri gibi).
//
// Standart dışı iki istek (Sublime eklentisi kullanır):
//   murekkep/onizleme   { textDocument, mod, baglanti } -> { html } (Sublime'ın kısıtlı HTML'i)
//   murekkep/istatistik { textDocument }                -> istatistik nesnesi

'use strict';

const fs = require('fs');
const path = require('path');
const { fileURLToPath, pathToFileURL } = require('url');
const M = require('./murekkep.js');
const D = require('./dil.js');
const { anaBelge } = require('./klasor.js');

// ------------------------------------------------------------------
// Mesajlaşma
// ------------------------------------------------------------------

let tampon = Buffer.alloc(0);
process.stdin.on('data', (parca) => {
  tampon = Buffer.concat([tampon, parca]);
  for (;;) {
    const bas = tampon.indexOf('\r\n\r\n');
    if (bas === -1) return;
    const m = /Content-Length:\s*(\d+)/i.exec(tampon.slice(0, bas).toString('ascii'));
    if (!m) { tampon = tampon.slice(bas + 4); continue; }
    const uzunluk = Number(m[1]);
    if (tampon.length < bas + 4 + uzunluk) return;
    const govde = tampon.slice(bas + 4, bas + 4 + uzunluk).toString('utf8');
    tampon = tampon.slice(bas + 4 + uzunluk);
    let mesaj;
    try { mesaj = JSON.parse(govde); } catch (e) { continue; }
    isle(mesaj);
  }
});
process.stdin.on('end', () => process.exit(0));

function gonder(mesaj) {
  const veri = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...mesaj }), 'utf8');
  process.stdout.write(`Content-Length: ${veri.length}\r\n\r\n`);
  process.stdout.write(veri);
}

const yanit = (id, result) => gonder({ id, result });
const bildirim = (method, params) => gonder({ method, params });

// ------------------------------------------------------------------
// Belgeler
// ------------------------------------------------------------------

// uri -> { metin, yol, belge, ana, bakis, zamanlayici }
// belge: bu dosyanın tek başına ağacı (renklendirme parçaları için)
// ana: bu dosya bir kitabın bölümüyse kitabın ana dosyası; bakis: kitabın içinden bu dosyaya bakış
const belgeler = new Map();

const uridenYol = (uri) => {
  try { return fileURLToPath(uri).replace(/\\/g, '/'); } catch (e) { return ''; }
};
const yoldanUri = (yol) => pathToFileURL(yol).href;

// Dahil edilen dosya açıksa editördeki hali, değilse diskteki hali okunur
function dosyaOku(yol) {
  for (const b of belgeler.values()) if (b.yol && b.yol.toLowerCase() === yol.toLowerCase()) return b.metin;
  try { return fs.readFileSync(yol, 'utf8'); } catch (e) { return null; }
}

function ayristir(b) {
  if (!b.belge) {
    b.belge = M.ayristir(b.metin, { dosya: b.yol, dahilOku: b.yol ? dosyaOku : undefined, parcalar: true });
    b.bakis = null;
  }
  return b.belge;
}

// Uyarılar, tanımlar ve önizleme için: bölüm dosyasıysa kitabın içinden, değilse kendisi
function bakis(b) {
  ayristir(b);
  if (!b.ana) return b.belge;
  if (!b.bakis) {
    const metin = dosyaOku(b.ana);
    const kok = metin === null ? null : M.ayristir(metin, { dosya: b.ana, dahilOku: dosyaOku });
    b.bakis = (kok && D.baglam(kok, b.yol, b.ana, metin)) || b.belge;
  }
  return b.bakis;
}

function anayiBul(b) {
  b.ana = b.yol ? anaBelge(b.yol, dosyaOku) : null;
  b.bakis = null;
}

// Metin her zaman \n ile tutulur; \r\n'li dosyada satır/sütun değişmez (sadece satır sonu kısalır)
const hazirla = (metin) => String(metin).replace(/\r\n?/g, '\n');

function aralik(k, [bas, son]) {
  const a = k.yerden(bas);
  const b = k.yerden(son);
  return { start: { line: a.satir, character: a.sutun }, end: { line: b.satir, character: b.sutun } };
}

const DERECE = { hata: 1, uyari: 2, bilgi: 3 };

function uyarilariGonder(uri) {
  const b = belgeler.get(uri);
  if (!b) return;
  const belge = bakis(b);
  const k = D.konumlar(b.metin);
  const tanilar = D.tanilar(belge, { dosya: b.ana || b.yol, dosyaVar: (y) => fs.existsSync(y) }, b.metin).map((u) => ({
    range: aralik(k, u.ara),
    severity: DERECE[u.derece] || 2,
    code: u.kod,
    source: 'mürekkep',
    message: u.mesaj,
  }));
  bildirim('textDocument/publishDiagnostics', { uri, diagnostics: tanilar });
}

function uyarilariIste(uri, gecikme = 150) {
  const b = belgeler.get(uri);
  if (!b) return;
  clearTimeout(b.zamanlayici);
  b.zamanlayici = setTimeout(() => uyarilariGonder(uri), gecikme);
}

// ------------------------------------------------------------------
// İstekler
// ------------------------------------------------------------------

const SEMBOL_TURU = { baslik: 15 /* String */, sahne: 12 /* Function */, kisi: 5 /* Class */ };
const TAMAMLAMA_TURU = { sahne: 3, bayrak: 6, degisken: 6, kisi: 18, blok: 14, durum: 12, renk: 16 };

function sembolCevir(k, s) {
  return {
    name: s.ad,
    detail: s.ayrinti,
    kind: SEMBOL_TURU[s.tur] || 13,
    range: aralik(k, s.ara),
    selectionRange: aralik(k, s.secimAra),
    children: s.cocuklar.map((c) => sembolCevir(k, c)),
  };
}

function belgeyiAl(params) {
  const b = belgeler.get(params.textDocument.uri);
  if (!b) return null;
  return { b, belge: bakis(b), yerel: ayristir(b), k: D.konumlar(b.metin) };
}

const ISTEKLER = {
  initialize: () => ({
    capabilities: {
      textDocumentSync: { openClose: true, change: 1, save: { includeText: false } },
      documentSymbolProvider: true,
      definitionProvider: true,
      hoverProvider: true,
      foldingRangeProvider: true,
      completionProvider: { triggerCharacters: ['>', '?', '$', '@', ':', '[', '{'] },
      semanticTokensProvider: { legend: { tokenTypes: D.TURLER, tokenModifiers: [] }, full: true },
    },
    serverInfo: { name: 'mürekkep', version: M.surum },
  }),

  shutdown: () => null,

  'textDocument/documentSymbol': (p) => {
    const a = belgeyiAl(p);
    return a ? D.semboller(a.yerel).map((s) => sembolCevir(a.k, s)) : [];
  },

  'textDocument/definition': (p) => {
    const a = belgeyiAl(p);
    if (!a) return null;
    const yer = a.k.yere(p.position.line, p.position.character);
    const dizin = a.b.yol ? path.dirname(a.b.yol) : '';
    const t = D.tanim(a.belge, a.b.metin, yer, {
      dosya: a.b.yol,
      notuBul: (hedef) => {
        for (const aday of [hedef, hedef + '.mrk']) {
          const y = path.join(dizin, aday);
          if (dizin && fs.existsSync(y)) return y.replace(/\\/g, '/');
        }
        return null;
      },
    });
    if (!t) return null;
    if (!t.dosya) return { uri: p.textDocument.uri, range: aralik(a.k, t.ara) };
    const satir = Math.max(0, (t.satir || 1) - 1);
    return { uri: yoldanUri(t.dosya), range: { start: { line: satir, character: 0 }, end: { line: satir, character: 0 } } };
  },

  'textDocument/hover': (p) => {
    const a = belgeyiAl(p);
    if (!a) return null;
    const u = D.ustune(a.belge, a.b.metin, a.k.yere(p.position.line, p.position.character));
    return u ? { contents: { kind: 'markdown', value: u.metin }, range: aralik(a.k, u.ara) } : null;
  },

  'textDocument/completion': (p) => {
    const a = belgeyiAl(p);
    if (!a) return null;
    // Tamamlama yazarken istenir; belge bir an önceki halde olabilir, bu yüzden yeniden ayrıştır
    a.b.belge = null;
    const belge = bakis(a.b);
    const t = D.tamamla(belge, a.b.metin, a.k.yere(p.position.line, p.position.character));
    if (!t) return { isIncomplete: false, items: [] };
    const r = aralik(a.k, [t.bas, t.son]);
    return {
      isIncomplete: false,
      items: t.ogeler.map((o) => ({
        label: o.etiket,
        detail: o.ayrinti,
        kind: TAMAMLAMA_TURU[o.tur] || 1,
        textEdit: { range: r, newText: o.ekle },
      })),
    };
  },

  'textDocument/foldingRange': (p) => {
    const a = belgeyiAl(p);
    return a ? D.katlama(a.yerel, a.b.metin).map((r) => ({ startLine: r.bas, endLine: r.son })) : [];
  },

  'textDocument/semanticTokens/full': (p) => {
    const a = belgeyiAl(p);
    if (!a) return { data: [] };
    // Protokol parçaları bir öncekine göre göreli yazar: satır farkı, sütun farkı, uzunluk, tür, değiştirici
    const veri = [];
    let oncekiSatir = 0;
    let oncekiSutun = 0;
    for (const [bas, son, tur] of D.anlamParcalari(a.yerel, a.b.metin)) {
      const { satir, sutun } = a.k.yerden(bas);
      veri.push(satir - oncekiSatir, satir === oncekiSatir ? sutun - oncekiSutun : sutun, son - bas, tur, 0);
      oncekiSatir = satir;
      oncekiSutun = sutun;
    }
    return { data: veri };
  },

  'murekkep/onizleme': (p) => {
    const a = belgeyiAl(p);
    if (!a) return { html: '' };
    const onizleme = require('./eklentiler/sublime/Murekkep/onizleme.js');
    return { html: onizleme.ciz(a.belge, { mod: p.mod, dosya: a.b.yol, baglanti: p.baglanti || '', metin: a.b.metin }) };
  },

  'murekkep/istatistik': (p) => {
    const a = belgeyiAl(p);
    return a ? M.istatistik(a.yerel) : null;
  },
};

const BILDIRIMLER = {
  initialized: () => {},
  exit: () => process.exit(0),
  'textDocument/didOpen': (p) => {
    const d = p.textDocument;
    const b = { metin: hazirla(d.text), yol: uridenYol(d.uri), belge: null, ana: null, bakis: null, zamanlayici: null };
    belgeler.set(d.uri, b);
    anayiBul(b);
    uyarilariIste(d.uri, 0);
  },
  'textDocument/didChange': (p) => {
    const b = belgeler.get(p.textDocument.uri);
    if (!b) return;
    const son = p.contentChanges[p.contentChanges.length - 1];
    b.metin = hazirla(son.text);
    b.belge = null;
    // Bu dosyayı dahil eden ya da aynı kitaptaki açık belgeler de değişmiş sayılır
    for (const [uri, x] of belgeler) {
      if (x !== b) x.belge = null;
      x.bakis = null;
      uyarilariIste(uri);
    }
  },
  'textDocument/didSave': () => {
    // Kaydedilen dosya yeni bir dahil satırı eklemiş olabilir: ana belgeler yeniden bulunur
    for (const [uri, x] of belgeler) { x.belge = null; anayiBul(x); uyarilariIste(uri); }
  },
  'textDocument/didClose': (p) => {
    const b = belgeler.get(p.textDocument.uri);
    if (b) clearTimeout(b.zamanlayici);
    belgeler.delete(p.textDocument.uri);
    bildirim('textDocument/publishDiagnostics', { uri: p.textDocument.uri, diagnostics: [] });
  },
};

function isle(m) {
  if (m.method && m.id !== undefined) {
    const fn = ISTEKLER[m.method];
    if (!fn) { gonder({ id: m.id, error: { code: -32601, message: 'Desteklenmiyor: ' + m.method } }); return; }
    try {
      yanit(m.id, fn(m.params || {}));
    } catch (e) {
      gonder({ id: m.id, error: { code: -32603, message: String((e && e.stack) || e) } });
    }
  } else if (m.method) {
    const fn = BILDIRIMLER[m.method];
    if (fn) {
      try { fn(m.params || {}); } catch (e) { process.stderr.write(String((e && e.stack) || e) + '\n'); }
    }
  }
}
