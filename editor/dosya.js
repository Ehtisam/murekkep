// Dosya ve klasör işlemleri, taslaklar, dışa aktarma.
//
// Chrome ve Edge dosyanın üstüne doğrudan kaydetmeye ve klasör okumaya izin veriyor
// (File System Access). Desteklemeyen tarayıcıda Aç dosya seçici, Kaydet indirme olur.
//
// Veri kaybına karşı:
//   - Her dosyanın kendi taslağı var (IndexedDB). Yazdıkça kaydedilir; sayfa kapansa da kalır.
//   - Dosya açılınca taslağı da varsa ve dosya taslak başladığından beri değişmemişse taslak geri gelir.
//   - Kaydederken dosya diskte, açıldığından beri başka bir yerde değişmişse önce sorulur.
//   - Pencereye dönünce dosya dışarıda değişmişse: değişiklik yoksa yeniden yüklenir, varsa uyarılır.
//   - Aynı dosya iki sekmede açılırsa uyarılır.

'use strict';

const dosyaTurleri = [{ description: 'Mürekkep belgesi', accept: { 'text/plain': ['.mrk'] } }];
const GORSEL_UZANTILARI = /\.(png|jpe?g|gif|svg|webp)$/i;

// Taslak ve günlük sayaç bu kimlikle saklanır
function kimlikHesapla(klasor, yol, tutamac, ad) {
  if (klasor && yol) return 'k:' + klasor.ad + '/' + yol;
  if (tutamac) return 'd:' + ad;
  return 'adsiz';
}
// sabitKimlik: dosya henüz izin beklerken taslak doğru yere yazılsın diye
let sabitKimlik = null;
const belgeKimligi = () => sabitKimlik || kimlikHesapla(durum.klasor, durum.yol, durum.tutamac, durum.dosyaAdi);

function dosyaAdiniGoster() {
  const el = $('dosyaAdi');
  if (durum.klasor && durum.yol) el.innerHTML = `<span class="klasor-adi">${kac(durum.klasor.ad)}/</span>${kac(durum.yol)}`;
  else el.textContent = durum.dosyaAdi;
  el.classList.toggle('kirli', kirliMi());
  document.title = (kirliMi() ? '• ' : '') + durum.dosyaAdi + ' · Mürekkep';
}

// --------------------------------------------------------------------
// Taslak
// --------------------------------------------------------------------

let taslakZamanlayici = null;
function taslakKaydet(hemen) {
  clearTimeout(taslakZamanlayici);
  const kaydet = () => {
    const kimlik = belgeKimligi();
    if (kirliMi()) {
      const kayit = { metin: kaynak.value, temel: durum.temel, zaman: Date.now(), dosyaAdi: durum.dosyaAdi };
      kayitlar.koy('taslak:' + kimlik, kayit);
      // Sayfa kapanırken IndexedDB yetişmeyebilir; son hali localStorage'a da yazılır
      depo.yaz('yedek', JSON.stringify({ kimlik, ...kayit }));
    } else {
      kayitlar.sil('taslak:' + kimlik);
      depo.sil('yedek');
    }
    oturumuKaydet();
  };
  if (hemen) kaydet();
  else taslakZamanlayici = setTimeout(kaydet, 500);
}

// Bir dosya için en yeni taslak: IndexedDB'deki ya da localStorage'daki yedek
async function taslakAl(kimlik) {
  const t = await kayitlar.al('taslak:' + kimlik);
  let y = null;
  try { y = JSON.parse(depo.oku('yedek') || 'null'); } catch (e) { y = null; }
  if (y && y.kimlik === kimlik && (!t || y.zaman > t.zaman)) return y;
  return t || null;
}

// Son açık dosya ve klasör: bir sonraki açılışta kaldığı yerden devam etmek için
function oturumuKaydet() {
  kayitlar.koy('son', {
    tutamac: durum.tutamac,
    klasor: durum.klasor ? durum.klasor.tutamac : null,
    yol: durum.yol,
    dosyaAdi: durum.dosyaAdi,
    kimlik: belgeKimligi(),
  });
}

// --------------------------------------------------------------------
// Belge yükleme
// --------------------------------------------------------------------

// Metni editöre koyar. temel: dosyanın diskteki hali (kirli mi diye buna bakılır)
function editoreKoy(metin, temel, ad, tutamac = null, yol = null) {
  sabitKimlik = null;
  kaynak.value = metin;
  durum.temel = temel;
  durum.dosyaAdi = ad;
  durum.tutamac = tutamac;
  durum.yol = yol;
  kaynak.setSelectionRange(0, 0);
  kaynak.scrollTop = 0;
  gecmisiSifirla();
  oyunuSifirla();
  gorselBellegiTemizle();
  dosyaAdiniGoster();
  yaziyiKur(null);
  ciz();
  gunlukBaslat();
  sekmeleriHaberdarEt();
  oturumuKaydet();
}

// Diskten okunan bir dosyayı açar; varsa taslağıyla karşılaştırır
async function dosyayiYukle(metin, ad, tutamac, yol, zaman = 0) {
  const taslak = await taslakAl(kimlikHesapla(durum.klasor, yol, tutamac, ad));
  durum.sonDegisme = zaman;
  if (taslak && taslak.metin !== metin) {
    if (taslak.temel === metin) {
      editoreKoy(taslak.metin, metin, ad, tutamac, yol);
      bildir('Kaydedilmemiş değişiklikler geri getirildi', {
        eylemler: [{ ad: 'Dosyadaki hali', fn: () => editoreKoy(metin, metin, ad, tutamac, yol) }],
      });
      return;
    }
    editoreKoy(metin, metin, ad, tutamac, yol);
    bildir('Bu dosyanın eski bir taslağı var ama dosya o zamandan beri değişmiş.', {
      eylemler: [{ ad: 'Taslağı aç', fn: () => editoreKoy(taslak.metin, metin, ad, tutamac, yol) }],
      sure: 0,
    });
    return;
  }
  editoreKoy(metin, metin, ad, tutamac, yol);
}

function kirliyiSor() {
  // Taslak zaten saklanıyor; ama dosyası olmayan bir belgeden ayrılmak taslağı ezer
  if (!kirliMi() || durum.tutamac) return true;
  return confirm('Bu belge hiçbir dosyaya kaydedilmedi. Yeni belgeye geçilirse tarayıcıdaki taslağı silinir. Devam edilsin mi?');
}

async function izinVar(tutamac, iste) {
  if (!tutamac || !tutamac.queryPermission) return true;
  const ayar = { mode: 'readwrite' };
  if ((await tutamac.queryPermission(ayar)) === 'granted') return true;
  if (!iste) return false;
  try { return (await tutamac.requestPermission(ayar)) === 'granted'; } catch (e) { return false; }
}

async function tutamactanAc(tutamac, yol = null) {
  const dosya = await tutamac.getFile();
  await dosyayiYukle(await dosya.text(), dosya.name, tutamac, yol, dosya.lastModified);
}

async function dosyaAc() {
  if (!kirliyiSor()) return;
  taslakKaydet(true);
  if (window.showOpenFilePicker) {
    try {
      const [tutamac] = await showOpenFilePicker({ types: dosyaTurleri });
      await tutamactanAc(tutamac, await klasordekiYol(tutamac));
    } catch (e) {
      if (e.name !== 'AbortError') bildir('Dosya açılamadı: ' + e.message);
    }
  } else {
    $('dosyaSec').click();
  }
}

$('dosyaSec').addEventListener('change', async (e) => {
  const dosya = e.target.files[0];
  if (dosya) await dosyayiYukle(await dosya.text(), dosya.name, null, null);
  e.target.value = '';
});

function yeniBelge() {
  if (!kirliyiSor()) return;
  taslakKaydet(true);
  const metin = '::meta\nbaşlık: \n::\n\n= \n';
  editoreKoy(metin, '', 'adsız.mrk');
  kaynak.setSelectionRange(15, 15); // "başlık: " satırının sonu
  kaynak.focus();
}

// --------------------------------------------------------------------
// Klasör: içindeki .mrk dosyaları (dahil etme ve [[not]] için) ve görseller
// --------------------------------------------------------------------

async function klasorOku(tutamac, onEk = '', sonuc = { dosyalar: new Map(), gorseller: new Map() }, derinlik = 0) {
  if (derinlik > 6) return sonuc;
  for await (const oge of tutamac.values()) {
    if (oge.name.startsWith('.') || oge.name === 'node_modules') continue;
    const yol = onEk + oge.name;
    if (oge.kind === 'directory') await klasorOku(oge, yol + '/', sonuc, derinlik + 1);
    else if (oge.name.endsWith('.mrk')) {
      const f = await oge.getFile();
      sonuc.dosyalar.set(yol, { tutamac: oge, metin: await f.text(), zaman: f.lastModified });
    } else if (GORSEL_UZANTILARI.test(oge.name)) sonuc.gorseller.set(yol, oge);
  }
  return sonuc;
}

async function klasoruKur(tutamac) {
  const { dosyalar, gorseller } = await klasorOku(tutamac);
  durum.klasor = { tutamac, ad: tutamac.name, dosyalar, gorseller };
  gorselBellegiTemizle();
}

async function klasorAc() {
  try {
    const tutamac = await showDirectoryPicker({ mode: 'readwrite' });
    await klasoruKur(tutamac);
    const eskiKimlik = belgeKimligi();
    durum.yol = durum.tutamac ? await klasordekiYol(durum.tutamac) : null;
    if (belgeKimligi() !== eskiKimlik) { kayitlar.sil('taslak:' + eskiKimlik); taslakKaydet(true); }
    dosyaAdiniGoster();
    oturumuKaydet();
    bildir(`${tutamac.name}: ${durum.klasor.dosyalar.size} .mrk dosyası`);
    ciz();
  } catch (e) {
    if (e.name !== 'AbortError') bildir('Klasör açılamadı: ' + e.message);
  }
}

// Dosya açık klasörün içindeyse klasöre göre yolunu verir
async function klasordekiYol(dosyaTutamaci) {
  if (!durum.klasor || !dosyaTutamaci) return null;
  try {
    const parcalar = await durum.klasor.tutamac.resolve(dosyaTutamaci);
    return parcalar ? parcalar.join('/') : null;
  } catch (e) {
    return null;
  }
}

// [[not]] -> klasördeki dosya yolu: tam yol, .mrk eklenmiş hali ya da sadece dosya adı
function notuBul(hedef) {
  if (!durum.klasor) return null;
  const d = durum.klasor.dosyalar;
  for (const a of [hedef, hedef + '.mrk']) if (d.has(a)) return a;
  const ad = hedef.toLocaleLowerCase('tr').replace(/\.mrk$/, '');
  for (const yol of d.keys()) {
    if (yol.split('/').pop().replace(/\.mrk$/, '').toLocaleLowerCase('tr') === ad) return yol;
  }
  return null;
}

async function klasordenAc(yol) {
  const d = durum.klasor && durum.klasor.dosyalar.get(yol);
  if (!d) return false;
  if (yol === durum.yol) return true;
  taslakKaydet(true);
  await tutamactanAc(d.tutamac, yol);
  return true;
}

// Görseller: klasördeki dosyadan tarayıcı adresi üretilir. html() senkron çalıştığı için
// ilk çizimde boş döner, görsel okununca kâğıt yeniden çizilir.
const gorselBellek = new Map(); // yol -> adres ('' = okunuyor)
function gorselBellegiTemizle() {
  for (const a of gorselBellek.values()) if (a) URL.revokeObjectURL(a);
  gorselBellek.clear();
}
function gorselAdresi(kaynakYol, dosya) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(kaynakYol) || !durum.klasor) return kaynakYol;
  const taban = Murekkep.yol.dizin(dosya || durum.yol || '');
  const yol = Murekkep.yol.birlestir(taban, kaynakYol);
  if (gorselBellek.has(yol)) return gorselBellek.get(yol);
  const tutamac = durum.klasor.gorseller.get(yol);
  if (!tutamac) return kaynakYol;
  gorselBellek.set(yol, '');
  tutamac.getFile().then((f) => {
    gorselBellek.set(yol, URL.createObjectURL(f));
    kagidiCiz();
  }, () => gorselBellek.delete(yol));
  return '';
}

// --------------------------------------------------------------------
// Kaydetme
// --------------------------------------------------------------------

async function kaydet(farkli = false) {
  const metin = kaynak.value;
  try {
    if (!farkli && durum.tutamac) {
      if (!(await izinVar(durum.tutamac, true))) { bildir('Dosyaya yazma izni verilmedi'); return; }
      // Dosya biz açtıktan sonra başka bir yerde değiştiyse sor
      const disarida = await (await durum.tutamac.getFile()).text();
      if (disarida !== durum.temel && disarida !== metin) {
        const tamam = confirm(`${durum.dosyaAdi} sen açtıktan sonra başka bir yerde değiştirilmiş.\n\nTamam: Buradaki hali o değişikliklerin üstüne yaz.\nİptal: Kaydetme.`);
        if (!tamam) return;
      }
      await yaz(durum.tutamac, metin);
    } else if (window.showSaveFilePicker) {
      const tutamac = await showSaveFilePicker({ suggestedName: durum.dosyaAdi, types: dosyaTurleri });
      const eskiKimlik = belgeKimligi();
      await yaz(tutamac, metin);
      durum.tutamac = tutamac;
      durum.dosyaAdi = tutamac.name;
      durum.yol = await klasordekiYol(tutamac);
      if (durum.yol) durum.klasor.dosyalar.set(durum.yol, { tutamac, metin, zaman: Date.now() });
      if (eskiKimlik !== belgeKimligi()) kayitlar.sil('taslak:' + eskiKimlik);
    } else {
      indir(durum.dosyaAdi, metin, 'text/plain');
    }
    durum.temel = metin;
    if (durum.tutamac) durum.sonDegisme = (await durum.tutamac.getFile()).lastModified;
    if (durum.klasor && durum.yol && durum.klasor.dosyalar.has(durum.yol)) {
      Object.assign(durum.klasor.dosyalar.get(durum.yol), { metin, zaman: durum.sonDegisme });
    }
    dosyaAdiniGoster();
    taslakKaydet(true);
    bildir('Kaydedildi');
  } catch (e) {
    if (e.name !== 'AbortError') bildir('Kaydedilemedi: ' + e.message);
  }
}

async function yaz(tutamac, metin) {
  const akis = await tutamac.createWritable();
  await akis.write(metin);
  await akis.close();
}

// --------------------------------------------------------------------
// Dışarıdaki değişiklikler: pencereye dönünce bakılır
// --------------------------------------------------------------------

let disariBakiliyor = false;
async function disariyaBak() {
  if (disariBakiliyor) return;
  disariBakiliyor = true;
  try {
    let klasorDegisti = false;
    if (durum.klasor && (await izinVar(durum.klasor.tutamac, false))) {
      for (const [yol, d] of durum.klasor.dosyalar) {
        if (yol === durum.yol) continue;
        try {
          const f = await d.tutamac.getFile();
          if (f.lastModified !== d.zaman) {
            d.zaman = f.lastModified;
            const metin = await f.text();
            if (metin !== d.metin) { d.metin = metin; klasorDegisti = true; }
          }
        } catch (e) { /* silinmiş olabilir */ }
      }
    }
    if (durum.tutamac && (await izinVar(durum.tutamac, false))) {
      const f = await durum.tutamac.getFile();
      if (f.lastModified !== durum.sonDegisme) {
        durum.sonDegisme = f.lastModified;
        const metin = await f.text();
        if (metin !== durum.temel) {
          if (!kirliMi()) {
            // Değişiklik yok: dışarıdaki hali yükle (geri alınabilir)
            const imlec = kaynak.selectionStart;
            durum.temel = metin;
            metniDegistir(0, kaynak.value.length, metin, [Math.min(imlec, metin.length), Math.min(imlec, metin.length)]);
            bildir('Dosya dışarıda değişti, yeniden yüklendi');
          } else {
            bildir('Dosya dışarıda da değişti. Kaydederken sorulacak.', {
              eylemler: [{ ad: 'Dışarıdaki hali yükle', fn: () => editoreKoy(metin, metin, durum.dosyaAdi, durum.tutamac, durum.yol) }],
            });
          }
          return;
        }
      }
    }
    if (klasorDegisti) ciz();
  } finally {
    disariBakiliyor = false;
  }
}

window.addEventListener('focus', disariyaBak);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') disariyaBak();
  else taslakKaydet(true);
});
window.addEventListener('pagehide', () => taslakKaydet(true));
window.addEventListener('beforeunload', (e) => {
  taslakKaydet(true);
  if (kirliMi() && durum.tutamac) e.preventDefault();
});

// Aynı dosya iki sekmede açıksa birbirlerine haber verirler
const kanal = window.BroadcastChannel ? new BroadcastChannel('murekkep') : null;
const sekmeKimligi = Math.random().toString(36).slice(2);
function sekmeleriHaberdarEt() {
  if (kanal) kanal.postMessage({ tur: 'acildi', kimlik: belgeKimligi(), sekme: sekmeKimligi });
}
if (kanal) {
  kanal.onmessage = (e) => {
    const m = e.data || {};
    if (m.sekme === sekmeKimligi || m.kimlik !== belgeKimligi() || m.kimlik === 'adsiz') return;
    if (m.tur === 'acildi') kanal.postMessage({ tur: 'buradaAcik', kimlik: m.kimlik, sekme: sekmeKimligi });
    bildir('Bu dosya başka bir sekmede de açık. Taslaklar birbirini ezebilir.', { sure: 6000 });
  };
}

// --------------------------------------------------------------------
// Sürükle bırak
// --------------------------------------------------------------------

document.addEventListener('dragover', (e) => {
  if (suruklenen !== null) return; // pano kartı sürükleniyor
  e.preventDefault();
  document.body.classList.add('birak');
});
document.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) document.body.classList.remove('birak');
});
document.addEventListener('drop', async (e) => {
  document.body.classList.remove('birak');
  const oge = e.dataTransfer.items && e.dataTransfer.items[0];
  if (!oge || oge.kind !== 'file') return;
  e.preventDefault();
  // Sürüklenen öğeye sadece bu olayın içinde erişilebiliyor; ilk await'ten önce ikisini de al
  const yedekDosya = oge.getAsFile();
  const tutamacSozu = oge.getAsFileSystemHandle ? oge.getAsFileSystemHandle().catch(() => null) : Promise.resolve(null);
  if (!kirliyiSor()) return;
  taslakKaydet(true);
  const tutamac = await tutamacSozu;
  if (tutamac && tutamac.kind === 'file') await tutamactanAc(tutamac, await klasordekiYol(tutamac));
  else if (yedekDosya) await dosyayiYukle(await yedekDosya.text(), yedekDosya.name, null, null);
});

// --------------------------------------------------------------------
// Dışa aktarma
// --------------------------------------------------------------------

function indir(ad, metin, tur) {
  const url = URL.createObjectURL(new Blob([metin], { type: tur + ';charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = ad;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const kokAd = () => durum.dosyaAdi.replace(/\.[^.]+$/, '');

function jsonIndir() {
  indir(kokAd() + '.json', Murekkep.json(guncelBelge()), 'application/json');
}

// Stil gorunum.js'ten gelir, sayfaya gömülür; indirilen HTML tek başına açılır
function htmlIndir() {
  const belge = guncelBelge();
  const govde = Murekkep.html(belge, { mod: durum.mod, matematik });
  const sayfa = Murekkep.sayfa({ baslik: belge.meta['başlık'] || kokAd(), css: MurekkepGorunum.tam, govde, dil: belge.meta.dil });
  indir(kokAd() + '.html', sayfa, 'text/html');
}

// Baskı: kâğıdı ayrı bir pencerede açıp yazdırma penceresini çağırır (PDF olarak kaydedilebilir)
function yazdir() {
  const belge = guncelBelge();
  const govde = Murekkep.html(belge, { mod: 'temiz', matematik, gorsel: gorselAdresi });
  const sayfa = Murekkep.sayfa({ baslik: belge.meta['başlık'] || kokAd(), css: MurekkepGorunum.tam, govde, dil: belge.meta.dil });
  const pencere = window.open('', '_blank');
  if (!pencere) { bildir('Açılır pencere engellendi'); return; }
  pencere.document.write(sayfa.replace('</body>', '<script>addEventListener("load", () => setTimeout(() => print(), 200));<\/script></body>'));
  pencere.document.close();
}

// --------------------------------------------------------------------
// Açılış: kaldığı yerden devam
// --------------------------------------------------------------------

async function oturumuGeriYukle(ornek) {
  const son = await kayitlar.al('son');
  if (son && son.klasor && (await izinVar(son.klasor, false))) {
    try { await klasoruKur(son.klasor); } catch (e) { durum.klasor = null; }
  }
  if (son && son.tutamac) {
    if (await izinVar(son.tutamac, false)) {
      try { await tutamactanAc(son.tutamac, son.yol); return; } catch (e) { /* dosya taşınmış olabilir */ }
    } else {
      // İzin bir tıklama ister: o zamana kadar taslağı (yoksa boş) göster
      const taslak = await taslakAl(son.kimlik);
      editoreKoy(taslak ? taslak.metin : '', taslak ? taslak.temel : '', son.dosyaAdi, son.tutamac, son.yol);
      sabitKimlik = son.kimlik;
      oturumuKaydet();
      bildir(`${son.dosyaAdi} dosyasına devam etmek için izin gerekiyor.`, {
        sure: 0,
        eylemler: [{
          ad: 'Dosyayı aç',
          fn: async () => {
            const tamam = await izinVar(son.tutamac, true);
            if (son.klasor && (await izinVar(son.klasor, true))) await klasoruKur(son.klasor);
            if (tamam) await tutamactanAc(son.tutamac, son.yol);
            else bildir('İzin verilmedi');
          },
        }],
      });
      return;
    }
  }
  const taslak = await taslakAl('adsiz');
  if (taslak) editoreKoy(taslak.metin, taslak.temel || '', taslak.dosyaAdi || 'adsız.mrk');
  else editoreKoy(ornek, ornek, 'liman-gecesi.mrk');
}
