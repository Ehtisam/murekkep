// Editörün ortak parçaları: durum, yardımcılar, tarayıcıdaki kayıtlar, bildirimler.
//
// Editör birkaç dosyaya bölünmüş düz betiklerden oluşur (çift tıklayınca açılsın diye modül
// değil). Hepsi aynı sayfada çalışır; birinin en üst düzeyde tanımladığı fonksiyonu öbürü
// doğrudan çağırabilir. Yüklenme sırası editor.html'de:
//   ortak -> yazi -> dosya -> kagit -> pano -> oynat -> surec -> ana

'use strict';

const $ = (id) => document.getElementById(id);
const kaynak = $('kaynak');
const vurgu = $('vurgu');
const isaret = $('isaret');
const kagit = $('kagit');
const pano = $('pano');
const oynat = $('oynat');
const alan = $('alan');
const surecPaneli = $('surec');

const durum = {
  mod: 'temiz',
  gorunum: 'ikisi',
  sekme: 'kagit',
  surecAcik: false,
  // Dosya
  dosyaAdi: 'adsız.mrk',
  tutamac: null, // FileSystemFileHandle: dosyanın üstüne kaydetmek için
  temel: '', // dosyanın diskteki hali (açıldığında ya da son kaydedildiğinde)
  sonDegisme: 0, // dosyanın diskteki değişme zamanı
  // Klasör açıksa: içindeki .mrk dosyaları ve görseller, bu dosyanın klasördeki yolu
  klasor: null, // { tutamac, ad, dosyalar: Map(yol -> { tutamac, metin, zaman }), gorseller: Map(yol -> tutamac) }
  yol: null,
  // Son ayrıştırma
  belge: null,
  uyarilar: [],
  istatistik: null,
  alternatifler: new Map(), // altNo -> düğüm (sadece bu dosyadakiler)
  kisiKartlari: new Map(), // @Ad yazılışı -> kişi düğümü
};

const kirliMi = () => kaynak.value !== durum.temel;

const kac = Murekkep.kac;

// Formüller: KaTeX MathML üretir, tarayıcı kendisi çizer
const matematik = window.katex
  ? (tex, blok) => katex.renderToString(tex, { output: 'mathml', displayMode: blok, throwOnError: false })
  : undefined;

// --------------------------------------------------------------------
// Tarayıcıdaki kayıtlar
// --------------------------------------------------------------------

// Küçük ayarlar (mod, görünüm...) localStorage'da. Her zaman çalışmayabilir (gizli pencere), o yüzden try.
const depo = {
  oku(anahtar) { try { return localStorage.getItem('murekkep.' + anahtar); } catch (e) { return null; } },
  yaz(anahtar, deger) { try { localStorage.setItem('murekkep.' + anahtar, deger); } catch (e) { /* yer yok ya da kapalı */ } },
  sil(anahtar) { try { localStorage.removeItem('murekkep.' + anahtar); } catch (e) { /* önemli değil */ } },
};

// Taslaklar ve dosya tutamaçları IndexedDB'de: tutamaçlar ancak orada saklanabiliyor,
// taslaklar da localStorage'ın 5 MB sınırına takılmasın.
const kayitlar = (() => {
  let db = null;
  const ac = () => db || (db = new Promise((tamam, red) => {
    const istek = indexedDB.open('murekkep', 1);
    istek.onupgradeneeded = () => istek.result.createObjectStore('kayit');
    istek.onsuccess = () => tamam(istek.result);
    istek.onerror = () => red(istek.error);
  }));
  const islem = async (tur, fn) => {
    const d = await ac();
    return new Promise((tamam, red) => {
      const istek = fn(d.transaction('kayit', tur).objectStore('kayit'));
      istek.onsuccess = () => tamam(istek.result);
      istek.onerror = () => red(istek.error);
    });
  };
  return {
    async al(anahtar) { try { return await islem('readonly', (s) => s.get(anahtar)); } catch (e) { return undefined; } },
    async koy(anahtar, deger) { try { await islem('readwrite', (s) => s.put(deger, anahtar)); return true; } catch (e) { return false; } },
    async sil(anahtar) { try { await islem('readwrite', (s) => s.delete(anahtar)); } catch (e) { /* zaten yok */ } },
  };
})();

// --------------------------------------------------------------------
// Bildirim: alttaki küçük kutu. eylemler: [{ ad, fn }] düğme olarak çıkar.
// --------------------------------------------------------------------

let bildirimZamanlayici = null;
function bildir(metin, { eylemler = [], sure = 2200 } = {}) {
  let el = document.querySelector('.bildirim');
  if (!el) {
    el = document.createElement('div');
    el.className = 'bildirim';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = '';
  const yazi = document.createElement('span');
  yazi.textContent = metin;
  el.appendChild(yazi);
  for (const e of eylemler) {
    const b = document.createElement('button');
    b.textContent = e.ad;
    b.addEventListener('click', () => { el.remove(); e.fn(); });
    el.appendChild(b);
  }
  if (eylemler.length) {
    const kapat = document.createElement('button');
    kapat.textContent = '×';
    kapat.title = 'Kapat';
    kapat.addEventListener('click', () => el.remove());
    el.appendChild(kapat);
  }
  clearTimeout(bildirimZamanlayici);
  if (sure) bildirimZamanlayici = setTimeout(() => el.remove(), eylemler.length ? Math.max(sure, 9000) : sure);
}

// --------------------------------------------------------------------
// Açılır kutular
// --------------------------------------------------------------------

// Kutuyu bir dikdörtgenin altına (sığmazsa üstüne) yerleştirir
function konumla(kutu, r) {
  const mr = kutu.getBoundingClientRect();
  kutu.style.left = Math.max(8, Math.min(r.left, innerWidth - mr.width - 8)) + 'px';
  kutu.style.top = (r.bottom + 6 + mr.height > innerHeight ? Math.max(8, r.top - mr.height - 6) : r.bottom + 6) + 'px';
}

function basiliYap(secici, deger) {
  document.querySelectorAll(secici).forEach((b) => b.setAttribute('aria-pressed', String(deger(b))));
}

// Bölüm durumu rozeti
function rozetSinifi(d) {
  return d === 'bitti' ? 'bitti' : d === 'taslak' ? 'taslak' : d ? 'gozden' : 'yok';
}
