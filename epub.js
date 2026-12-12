// Mürekkep belgesinden EPUB 3 e-kitap üretir. Sadece Node'un kendi modüllerini kullanır.
//
// EPUB aslında belli kurallarla dizilmiş bir ZIP dosyasıdır:
//   mimetype                 -> "application/epub+zip", sıkıştırılmadan, en başta
//   META-INF/container.xml   -> kitabın tarifinin nerede olduğu
//   OEBPS/kitap.opf          -> başlık, yazar, dosya listesi, okuma sırası
//   OEBPS/icindekiler.xhtml  -> içindekiler
//   OEBPS/bolum-N.xhtml      -> bölümler (XHTML: HTML'in XML kurallarına uyan hali)
//   OEBPS/stil.css, OEBPS/gorseller/...
//
// Kullanım: require('./epub.js').olustur(belge, { css, matematik, kaynakDizin, dosyaOku, ad }) -> Buffer

const zlib = require('zlib');
const crypto = require('crypto');
const Murekkep = require('./murekkep.js');

// ------------------------------------------------------------------
// ZIP yazıcı
// ------------------------------------------------------------------

const CRC_TABLOSU = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(veri) {
  let c = 0xffffffff;
  for (let i = 0; i < veri.length; i++) c = CRC_TABLOSU[(c ^ veri[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// dosyalar: [{ ad, veri: Buffer, sikistirma: bool }]
function zip(dosyalar) {
  const parcalar = [];
  const merkez = [];
  let yer = 0;
  // ZIP tarihleri MS-DOS biçimindedir; sabit bir tarih çıktıyı her seferinde aynı yapar
  const saat = 0;
  const tarih = ((2026 - 1980) << 9) | (1 << 5) | 1;

  for (const d of dosyalar) {
    const ad = Buffer.from(d.ad, 'utf8');
    const ham = Buffer.isBuffer(d.veri) ? d.veri : Buffer.from(d.veri, 'utf8');
    const sikistir = d.sikistirma !== false;
    const veri = sikistir ? zlib.deflateRawSync(ham) : ham;
    const crc = crc32(ham);

    const yerel = Buffer.alloc(30);
    yerel.writeUInt32LE(0x04034b50, 0);
    yerel.writeUInt16LE(20, 4);
    yerel.writeUInt16LE(0x0800, 6); // dosya adları UTF-8
    yerel.writeUInt16LE(sikistir ? 8 : 0, 8);
    yerel.writeUInt16LE(saat, 10);
    yerel.writeUInt16LE(tarih, 12);
    yerel.writeUInt32LE(crc, 14);
    yerel.writeUInt32LE(veri.length, 18);
    yerel.writeUInt32LE(ham.length, 22);
    yerel.writeUInt16LE(ad.length, 26);
    yerel.writeUInt16LE(0, 28);
    parcalar.push(yerel, ad, veri);

    const m = Buffer.alloc(46);
    m.writeUInt32LE(0x02014b50, 0);
    m.writeUInt16LE(20, 4);
    m.writeUInt16LE(20, 6);
    m.writeUInt16LE(0x0800, 8);
    m.writeUInt16LE(sikistir ? 8 : 0, 10);
    m.writeUInt16LE(saat, 12);
    m.writeUInt16LE(tarih, 14);
    m.writeUInt32LE(crc, 16);
    m.writeUInt32LE(veri.length, 20);
    m.writeUInt32LE(ham.length, 24);
    m.writeUInt16LE(ad.length, 28);
    m.writeUInt32LE(yer, 42);
    merkez.push(m, ad);

    yer += yerel.length + ad.length + veri.length;
  }

  const merkezVeri = Buffer.concat(merkez);
  const son = Buffer.alloc(22);
  son.writeUInt32LE(0x06054b50, 0);
  son.writeUInt16LE(dosyalar.length, 8);
  son.writeUInt16LE(dosyalar.length, 10);
  son.writeUInt32LE(merkezVeri.length, 12);
  son.writeUInt32LE(yer, 16);
  return Buffer.concat([...parcalar, merkezVeri, son]);
}

// ------------------------------------------------------------------
// Kitap
// ------------------------------------------------------------------

const kac = Murekkep.kac;

// HTML'i XHTML'e çevirir: boş etiketler kendini kapatır (<br> -> <br/>)
const xhtml = (s) => s.replace(/<(br|hr|img|meta|link|input|col|wbr)\b([^>]*?)\s*\/?>/g, '<$1$2/>');

const GORSEL_TURLERI = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp' };

// Üst düzeydeki dahil edilen dosyaları açar: bölümler çoğu zaman ayrı dosyalarda durur
function duzlestir(dugumler) {
  const sonuc = [];
  for (const d of dugumler) {
    if (d.tur === 'dahil' && d.cocuklar) sonuc.push(...duzlestir(d.cocuklar));
    else sonuc.push(d);
  }
  return sonuc;
}

// Belgeyi bölümlere ayırır: en üst düzeyde birden fazla geçen en büyük başlık seviyesi
function bolumle(dugumler) {
  const sayac = {};
  for (const d of dugumler) if (d.tur === 'baslik') sayac[d.seviye] = (sayac[d.seviye] || 0) + 1;
  const seviye = Object.keys(sayac).map(Number).sort((a, b) => a - b).find((s) => sayac[s] > 1);
  if (!seviye) return [dugumler];
  const bolumler = [[]];
  for (const d of dugumler) {
    if (d.tur === 'baslik' && d.seviye === seviye && bolumler[bolumler.length - 1].length) bolumler.push([]);
    bolumler[bolumler.length - 1].push(d);
  }
  return bolumler;
}

function sayfaXhtml(baslik, govde, dil) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${kac(dil)}" lang="${kac(dil)}">
<head>
<meta charset="utf-8"/>
<title>${kac(baslik)}</title>
<link rel="stylesheet" type="text/css" href="stil.css"/>
</head>
<body>
${xhtml(govde)}
</body>
</html>
`;
}

function olustur(belge, ayar = {}) {
  const meta = belge.meta;
  const baslik = meta['başlık'] || ayar.ad || 'Mürekkep';
  const yazar = meta.yazar || '';
  const dil = meta.dil || 'tr';
  const kimlik = meta.kimlik || 'urn:uuid:' + uuidUret(baslik + '|' + yazar);

  // Görseller: göreli yolları kitabın içine kopyalanır
  const gorseller = new Map(); // kaynak yol -> { ad, tur, veri }
  Murekkep.gez(belge.cocuklar, (d, dosya) => {
    if (d.tur !== 'gorsel' || !d.kaynak || /^[a-z][a-z0-9+.-]*:/i.test(d.kaynak)) return;
    const taban = dosya ? Murekkep.yol.dizin(dosya) : (ayar.kaynakDizin || '').replace(/\\/g, '/');
    const yol = Murekkep.yol.birlestir(taban, d.kaynak);
    if (gorseller.has(d.kaynak)) return;
    const uzanti = (d.kaynak.split('.').pop() || '').toLowerCase();
    const veri = ayar.dosyaOku ? ayar.dosyaOku(yol) : null;
    if (!veri || !GORSEL_TURLERI[uzanti]) return;
    const ad = `gorseller/${gorseller.size + 1}.${uzanti}`;
    gorseller.set(d.kaynak, { ad, tur: GORSEL_TURLERI[uzanti], veri });
  });

  const htmlAyar = {
    matematik: ayar.matematik,
    gorsel: (k) => (gorseller.has(k) ? gorseller.get(k).ad : ''),
  };

  const bolumler = bolumle(duzlestir(belge.cocuklar)).map((dugumler, i) => {
    const ilkBaslik = dugumler.find((d) => d.tur === 'baslik');
    const ad = ilkBaslik ? Murekkep.duzMetin(ilkBaslik.icerik, meta) : baslik;
    const parca = Object.assign({}, belge, { cocuklar: dugumler });
    const govde = Murekkep.html(parca, htmlAyar);
    return { dosya: `bolum-${i + 1}.xhtml`, ad, govde, matematik: govde.includes('<math') };
  });

  const icindekiler = `<nav epub:type="toc" id="toc"><h1>İçindekiler</h1><ol>${bolumler
    .map((b) => `<li><a href="${b.dosya}">${kac(b.ad)}</a></li>`)
    .join('')}</ol></nav>`;

  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="kimlik" xml:lang="${kac(dil)}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="kimlik">${kac(kimlik)}</dc:identifier>
<dc:title>${kac(baslik)}</dc:title>
<dc:language>${kac(dil)}</dc:language>
${yazar ? `<dc:creator>${kac(yazar)}</dc:creator>\n` : ''}<meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</meta>
</metadata>
<manifest>
<item id="icindekiler" href="icindekiler.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="stil" href="stil.css" media-type="text/css"/>
${bolumler.map((b, i) => `<item id="b${i + 1}" href="${b.dosya}" media-type="application/xhtml+xml"${b.matematik ? ' properties="mathml"' : ''}/>`).join('\n')}
${[...gorseller.values()].map((g, i) => `<item id="g${i + 1}" href="${g.ad}" media-type="${g.tur}"/>`).join('\n')}
</manifest>
<spine>
${bolumler.map((b, i) => `<itemref idref="b${i + 1}"/>`).join('\n')}
</spine>
</package>
`;

  const container = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/kitap.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>
`;

  // E-kitap okuyucuları kendi kenar boşluklarını ve gece modunu verir
  const css = (ayar.css || '') + '\n.mrk { max-width: none; }\n';

  return zip([
    { ad: 'mimetype', veri: 'application/epub+zip', sikistirma: false },
    { ad: 'META-INF/container.xml', veri: container },
    { ad: 'OEBPS/kitap.opf', veri: opf },
    { ad: 'OEBPS/icindekiler.xhtml', veri: sayfaXhtml('İçindekiler', icindekiler, dil) },
    { ad: 'OEBPS/stil.css', veri: css },
    ...bolumler.map((b) => ({ ad: 'OEBPS/' + b.dosya, veri: sayfaXhtml(b.ad, b.govde, dil) })),
    ...[...gorseller.values()].map((g) => ({ ad: 'OEBPS/' + g.ad, veri: g.veri })),
  ]);
}

// Aynı başlık ve yazar her seferinde aynı kimliği verir (okuyucular kitabı tanısın diye)
function uuidUret(tohum) {
  const h = crypto.createHash('sha1').update(tohum).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

module.exports = { olustur, zip };
