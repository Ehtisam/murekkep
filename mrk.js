#!/usr/bin/env node
// Mürekkep komut satırı aracı. Kullanım için: node mrk.js --yardim

const fs = require('fs');
const path = require('path');
const Murekkep = require('./murekkep.js');
const Dil = require('./dil.js');

const YARDIM = `Mürekkep ${Murekkep.surum}

Kullanım: node mrk.js <belge.mrk ...> [seçenekler]

Ne üretilsin (biri seçilir, verilmezse HTML):
  (yok)            belge.html, temiz okuma
  --calisma        belge.html, çalışma modu (notlar, çizikler, alternatifler görünür)
  --json           belge.json, belgenin ağacı
  --hikaye         belge.hikaye.json, sahneler, seçenekler ve bayraklar (oyun motorları için)
  --epub           belge.epub, e-kitap
  --pdf            belge.pdf, baskı (Edge ya da Chrome gerekir)
  --kontrol        uyarıları listeler; uyarı varsa çıkış kodu 1
  --istatistik     kelime sayısı, bölümler, yazma süreci sayaçları

Ayarlar:
  -o, --cikti <yol>  çıktı dosyası; "-" ekrana yazar (tek belge için)
  --konum          JSON'a satır numaraları, aralıklar ve uyarılar da yazılır
  --bicim json     --kontrol ve --istatistik çıktısı JSON olsun (araçlar için)
  --izle           belge ya da dahil ettikleri değişince yeniden üret
  --ac             üretilen dosyayı aç
  -h, --yardim     bu metin
  -v, --surum      sürüm

Belge yerine "-" yazılırsa metin standart girdiden okunur.
`;

// ------------------------------------------------------------------
// Argümanlar
// ------------------------------------------------------------------

const BAYRAKLAR = new Set(['calisma', 'json', 'hikaye', 'epub', 'pdf', 'kontrol', 'istatistik', 'konum', 'izle', 'ac']);
const DEGERLI = { o: 'cikti', cikti: 'cikti', bicim: 'bicim' };
const KISA = { h: 'yardim', v: 'surum' };

function argumanlariOku(argv) {
  const sonuc = { dosyalar: [], secenek: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-' || !a.startsWith('-')) { sonuc.dosyalar.push(a); continue; }
    let [ad, deger] = a.replace(/^--?/, '').split('=');
    ad = KISA[ad] || ad;
    if (ad === 'yardim' || ad === 'help') { sonuc.secenek.yardim = true; continue; }
    if (ad === 'surum' || ad === 'version') { sonuc.secenek.surum = true; continue; }
    if (DEGERLI[ad]) {
      if (deger === undefined) deger = argv[++i];
      if (deger === undefined) hata(`--${ad} bir değer bekliyor`);
      sonuc.secenek[DEGERLI[ad]] = deger;
      continue;
    }
    if (!BAYRAKLAR.has(ad)) hata(`Bilinmeyen seçenek: ${a}\n"node mrk.js --yardim" ile seçeneklere bakabilirsin.`);
    sonuc.secenek[ad] = true;
  }
  return sonuc;
}

function hata(mesaj, kod = 2) {
  console.error(mesaj);
  process.exit(kod);
}

// ------------------------------------------------------------------
// Belge okuma
// ------------------------------------------------------------------

const ileriEgik = (y) => y.replace(/\\/g, '/');

// Bir belgeyi okur ve ayrıştırır. Dahil edilen dosyaların metinleri de saklanır
// (uyarıların sütununu bulmak ve --izle için).
function belgeOku(dosya, ayar) {
  const stdin = dosya === '-';
  const tamYol = stdin ? ileriEgik(path.resolve('belge.mrk')) : ileriEgik(path.resolve(dosya));
  let metin;
  try {
    metin = stdin ? fs.readFileSync(0, 'utf8') : fs.readFileSync(tamYol, 'utf8');
  } catch (e) {
    hata(`${dosya}: okunamadı (${e.code === 'ENOENT' ? 'dosya yok' : e.code || e.message})`);
  }
  const metinler = new Map([[tamYol, metin]]);
  const dahilOku = (yol) => {
    try {
      const m = fs.readFileSync(yol, 'utf8');
      metinler.set(yol, m);
      return m;
    } catch (e) {
      metinler.set(yol, null);
      return null;
    }
  };
  const belge = Murekkep.ayristir(metin, { dosya: tamYol, dahilOku, parcalar: false });
  return { dosya, tamYol, metin, metinler, belge, stdin, ad: stdin ? 'belge' : path.basename(dosya, path.extname(dosya)) };
}

// Karakter yerinden satır ve sütun (1'den başlar)
function sutunBul(metin, yer) {
  if (metin == null || yer == null) return null;
  const once = metin.replace(/\r\n?/g, '\n').slice(0, yer);
  return yer - (once.lastIndexOf('\n') + 1) + 1;
}

// ------------------------------------------------------------------
// Çıktılar
// ------------------------------------------------------------------

// Formüller için KaTeX (MathML çıktısı: tarayıcı kendisi çizer, yazı tipi gerekmez)
let katexBellek;
function matematik() {
  if (katexBellek === undefined) {
    try { katexBellek = require('./kutuphane/katex/katex.min.js'); } catch (e) { katexBellek = null; }
  }
  const katex = katexBellek;
  return katex ? (tex, blok) => katex.renderToString(tex, { output: 'mathml', displayMode: blok, throwOnError: false }) : undefined;
}

const gorunum = require('./gorunum.js');
const css = () => gorunum.tam;

// Görsel yolları yazıldıkları dosyanın klasörüne göredir. HTML başka bir yere yazılıyorsa
// (-o ya da dahil edilen dosyadaki görsel) yolu HTML'in klasörüne göre yeniden kurarız.
function gorselYolu(b, hedefDizin) {
  return (kaynak, dosya) => {
    if (/^[a-z][a-z0-9+.-]*:/i.test(kaynak)) return kaynak;
    const tam = path.join(path.dirname(dosya || b.tamYol), kaynak);
    return ileriEgik(path.relative(hedefDizin, tam));
  };
}

function htmlSayfa(b, mod, hedefDizin) {
  const govde = Murekkep.html(b.belge, { mod, matematik: matematik(), gorsel: gorselYolu(b, hedefDizin || path.dirname(b.tamYol)) });
  return Murekkep.sayfa({ baslik: b.belge.meta['başlık'] || b.ad, css: css(), govde, dil: b.belge.meta.dil });
}

function kontrolMetni(b, bicim) {
  const goster = (y) => (y ? ileriEgik(path.relative(process.cwd(), y)) || y : ileriEgik(path.relative(process.cwd(), b.tamYol)));
  let uyarilar;
  let not = '';
  // Bu dosya bir kitabın bölümüyse kitabın bütününe göre kontrol edilir (sahneler, meta, bayraklar)
  const ana = b.stdin ? null : require('./klasor.js').anaBelge(b.tamYol);
  if (ana) {
    const a = belgeOku(ana);
    const baglam = Dil.baglam(a.belge, b.tamYol, ana, a.metin);
    if (baglam) {
      uyarilar = Dil.tanilar(baglam, { dosya: ana, dosyaVar: (y) => fs.existsSync(y) }, b.metin);
      not = `(${goster(ana)} belgesinin parçası olarak kontrol edildi)`;
    }
  }
  if (!uyarilar) uyarilar = Murekkep.kontrol(b.belge, { dosya: b.tamYol, dosyaVar: (y) => fs.existsSync(y) });
  const satirlar = uyarilar.map((u) => {
    const dosya = u.dosya || b.tamYol;
    const sutun = u.ara ? sutunBul(b.metinler.get(dosya), u.ara[0]) : 1;
    return { dosya: goster(u.dosya), satir: u.satir, sutun: sutun || 1, derece: u.derece, kod: u.kod, mesaj: u.mesaj };
  });
  if (bicim === 'json') return { metin: JSON.stringify(satirlar, null, 2), sayi: satirlar.length };
  // dosya:satır:sütun: derece: mesaj [kod] — editörler bu biçimi tanır
  const DERECE = { hata: 'hata', uyari: 'uyarı', bilgi: 'bilgi' };
  let metin = satirlar.length
    ? satirlar.map((u) => `${u.dosya}:${u.satir}:${u.sutun}: ${DERECE[u.derece]}: ${u.mesaj} [${u.kod}]`).join('\n')
    : `${goster(null)}: sorun yok.`;
  if (not) metin += '\n' + not;
  return { metin, sayi: satirlar.filter((u) => u.derece !== 'bilgi').length };
}

function istatistikMetni(b, bicim) {
  const ist = Murekkep.istatistik(b.belge);
  if (bicim === 'json') return JSON.stringify(ist, null, 2);
  const yuzde = ist.hedef ? ` / ${ist.hedef} (%${Math.round((ist.kelime / ist.hedef) * 100)})` : '';
  const satirlar = [
    `Kelime:        ${ist.kelime}${yuzde}`,
  ];
  if (ist.kalanGun !== null) {
    satirlar.push(`Son tarih:     ${ist.son} (${ist.kalanGun > 0 ? `${ist.kalanGun} gün kaldı` : 'geçti'}${ist.gunluk ? `, günde ~${ist.gunluk} kelime` : ''})`);
  }
  satirlar.push(
    `Kenar notu:    ${ist.notlar}`,
    `Açık soru:     ${ist.sorular}`,
    `Boşluk:        ${ist.bosluklar}`,
    `Çizik:         ${ist.cizikler}`,
    `Alternatif:    ${ist.alternatifler}`,
    `Çekmece:       ${ist.cekmeceler}`,
  );
  if (ist.bolumler.length) satirlar.push('');
  for (const bl of ist.bolumler) {
    satirlar.push(`${'  '.repeat(bl.seviye - 1)}= ${bl.metin}${bl.durum ? ` [${bl.durum}]` : ''}  (${bl.kelime})`);
  }
  return satirlar.join('\n');
}

// PDF: HTML'i yazar, Edge ya da Chrome'a "yazdır" dedirtir.
function tarayiciBul() {
  if (process.env.MRK_TARAYICI) return process.env.MRK_TARAYICI;
  const adaylar = process.platform === 'win32'
    ? [
        `${process.env['ProgramFiles(x86)']}\\Microsoft\\Edge\\Application\\msedge.exe`,
        `${process.env.ProgramFiles}\\Microsoft\\Edge\\Application\\msedge.exe`,
        `${process.env.ProgramFiles}\\Google\\Chrome\\Application\\chrome.exe`,
        `${process.env['ProgramFiles(x86)']}\\Google\\Chrome\\Application\\chrome.exe`,
        `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
      ]
    : process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
      : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
  return adaylar.find((a) => a && fs.existsSync(a)) || null;
}

function pdfYaz(b, hedef) {
  const tarayici = tarayiciBul();
  if (!tarayici) hata('PDF için Edge ya da Chrome bulunamadı. Yolunu MRK_TARAYICI ortam değişkeniyle verebilirsin.');
  const { execFileSync } = require('child_process');
  const os = require('os');
  // Görsellerin göreli yolları çalışsın diye geçici HTML belgenin yanına yazılır
  const gecici = path.join(b.stdin ? os.tmpdir() : path.dirname(b.tamYol), `.${b.ad}.mrk-baski.html`);
  fs.writeFileSync(gecici, htmlSayfa(b, 'temiz'), 'utf8');
  try {
    execFileSync(tarayici, [
      '--headless', '--disable-gpu', '--no-pdf-header-footer', '--print-to-pdf-no-header',
      `--print-to-pdf=${path.resolve(hedef)}`, 'file:///' + ileriEgik(path.resolve(gecici)),
    ], { stdio: 'ignore', timeout: 60000 });
  } finally {
    fs.rmSync(gecici, { force: true });
  }
  if (!fs.existsSync(hedef)) hata('PDF yazılamadı.');
}

// ------------------------------------------------------------------
// Bir belgeyi işler
// ------------------------------------------------------------------

function isle(dosya, s) {
  const b = belgeOku(dosya, s);
  const bicim = s.bicim;

  if (s.kontrol) {
    const { metin, sayi } = kontrolMetni(b, bicim);
    console.log(metin);
    return { b, kod: sayi ? 1 : 0 };
  }
  if (s.istatistik) {
    console.log(istatistikMetni(b, bicim));
    return { b, kod: 0 };
  }

  const uzanti = s.json ? '.json' : s.hikaye ? '.hikaye.json' : s.epub ? '.epub' : s.pdf ? '.pdf' : '.html';
  const ekrana = s.cikti === '-';
  const hedef = ekrana ? null : s.cikti || path.join(b.stdin ? '.' : path.dirname(b.dosya), b.ad + uzanti);
  const hedefDizin = path.resolve(hedef ? path.dirname(hedef) : '.');

  let icerik;
  if (s.json) icerik = Murekkep.json(b.belge, { konum: s.konum });
  else if (s.hikaye) icerik = Murekkep.json(Murekkep.hikaye(b.belge), { konum: s.konum });
  else if (!s.epub && !s.pdf) icerik = htmlSayfa(b, s.calisma ? 'calisma' : 'temiz', hedefDizin);

  if (s.epub) {
    const epub = require('./epub.js');
    const veri = epub.olustur(b.belge, {
      css: gorunum.renkler + '\n' + gorunum.belge,
      matematik: matematik(),
      kaynakDizin: path.dirname(b.tamYol),
      dosyaOku: (y) => { try { return fs.readFileSync(y); } catch (e) { return null; } },
      ad: b.ad,
    });
    if (ekrana) process.stdout.write(veri);
    else fs.writeFileSync(hedef, veri);
  } else if (s.pdf) {
    if (ekrana) hata('PDF ekrana yazılamaz; -o ile bir dosya adı ver.');
    pdfYaz(b, hedef);
  } else if (ekrana) {
    process.stdout.write(icerik);
  } else {
    fs.writeFileSync(hedef, icerik, 'utf8');
  }

  if (!ekrana) {
    console.error(`${hedef} yazıldı.`);
    for (const u of Murekkep.kontrol(b.belge).filter((x) => x.derece !== 'bilgi').slice(0, 5)) {
      console.error(`  uyarı ${u.dosya ? path.basename(u.dosya) + ':' : ''}${u.satir}: ${u.mesaj}`);
    }
    if (s.ac) ac(hedef);
  }
  return { b, kod: 0 };
}

// --ac: çıktıyı varsayılan programla (HTML için tarayıcı) aç
function ac(dosya) {
  const { spawn } = require('child_process');
  const tam = path.resolve(dosya);
  const [komut, args] =
    process.platform === 'win32' ? ['cmd', ['/c', 'start', '', tam]] :
    process.platform === 'darwin' ? ['open', [tam]] :
    ['xdg-open', [tam]];
  spawn(komut, args, { detached: true, stdio: 'ignore' }).unref();
}

// ------------------------------------------------------------------
// Ana akış
// ------------------------------------------------------------------

const { dosyalar, secenek: s } = argumanlariOku(process.argv.slice(2));

if (s.yardim) { console.log(YARDIM); process.exit(0); }
if (s.surum) { console.log(Murekkep.surum); process.exit(0); }
if (!dosyalar.length) hata(YARDIM, 2);
const turSayisi = ['calisma', 'json', 'hikaye', 'epub', 'pdf', 'kontrol', 'istatistik'].filter((k) => s[k] && k !== 'calisma').length;
if (turSayisi > 1) hata('Bir seferde tek çıktı türü seçilebilir (--json, --hikaye, --epub, --pdf, --kontrol, --istatistik).');
if (s.cikti && s.cikti !== '-' && dosyalar.length > 1) hata('-o tek belgeyle kullanılır.');
if (s.izle && dosyalar.includes('-')) hata('--izle standart girdiyle kullanılamaz.');

let sonKod = 0;
const sonuclar = dosyalar.map((d) => {
  const r = isle(d, s);
  sonKod = Math.max(sonKod, r.kod);
  return r;
});

if (!s.izle) process.exit(sonKod);

// --izle: belgeyi ve dahil ettiği dosyaları izler, değişince yeniden üretir
const izleyiciler = new Map();
function izle(dosya, yollar) {
  let zamanlayici = null;
  for (const yol of yollar) {
    if (izleyiciler.has(yol)) continue;
    try {
      izleyiciler.set(yol, fs.watch(yol, () => {
        clearTimeout(zamanlayici);
        zamanlayici = setTimeout(() => {
          try {
            const r = isle(dosya, s);
            izle(dosya, [...r.b.metinler.keys()]);
          } catch (e) {
            console.error(e.message);
          }
        }, 120);
      }));
    } catch (e) { /* yok olan dosya izlenemez */ }
  }
}
sonuclar.forEach((r, i) => izle(dosyalar[i], [...r.b.metinler.keys()]));
console.error('İzleniyor. Durdurmak için Ctrl+C.');
