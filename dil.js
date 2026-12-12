// Mürekkep dil özellikleri: editörlerin "akıllı" kısmı, hangi editörde olursa olsun aynı.
//
// Dil sunucusu (lsp.js, Sublime ve başka editörler için) ve VS Code eklentisi bunu kullanır.
// Hepsi ayrıştırılmış belge ve metin üzerinde çalışır; editörden hiçbir şey bilmez.
//
//   tanilar(belge, ayar)            -> uyarılar, kaynak aralığıyla
//   semboller(belge)                -> başlıklar, sahneler, karakterler (iç içe)
//   tanim(belge, metin, yer, ayar)  -> imlecin üstündekinin tanımı nerede
//   tamamla(belge, metin, yer)      -> imleçte ne yazılabilir
//   ustune(belge, metin, yer)       -> imlecin üstündekinin açıklaması (Markdown)
//   katlama(belge, metin)           -> katlanabilir satır aralıkları
//   anlamParcalari(belge, metin)    -> renklendirme parçaları, iç içe değil, satır satır
//   konumlar(metin)                 -> karakter yeri <-> (satır, sütun) çevirici
//   anaBelgeBul(yol, dosyalar)      -> bu dosyayı dahil eden en üstteki belge
//   baglam(anaBelge, yol, anaYol, anaMetin) -> bir bölüm dosyasını kitabın içinde görmek için
//
// Bölüm dosyaları: başka bir dosyaya dahil edilen dosya tek başına sahneleri, meta'yı ve
// bayrakları bilmez. baglam() ana belgenin ağacını alır ve bu dosyanın kısmına odaklanır;
// yukarıdaki fonksiyonlara belge yerine bu verilince uyarılar ve tanımlar kitaba göre olur.
//
// "yer" her zaman metindeki karakter sırasıdır (JavaScript dizgisi gibi UTF-16).
// Satır ve sütunlar 0'dan başlar (dil sunucusu protokolü gibi).

(function (kok, fabrika) {
  // Obsidian eklentisinde Murekkep aynı pakette hazır gelir; Node'da dosyadan okunur
  if (typeof module === 'object' && module.exports) module.exports = fabrika(typeof Murekkep !== 'undefined' ? Murekkep : require('./murekkep.js'));
  else kok.MurekkepDil = fabrika(kok.Murekkep);
})(typeof self !== 'undefined' ? self : this, function (M) {
  'use strict';

  // Renklendirme parça türleri. Sıra önemli: dil sunucusu türleri numarasıyla gönderir.
  const TURLER = [
    'isaret', 'yorum', 'blok', 'blokArg', 'baslik', 'durum', 'kalin', 'italik', 'alti', 'vurgu',
    'cizik', 'kod', 'matematik', 'baglanti', 'etiket', 'kisi', 'dipnot', 'degisken', 'alt', 'renk',
    'anlam', 'bosluk', 'not', 'soru', 'hedef', 'kosul', 'bayrak', 'konusan', 'dusunce', 'yon',
  ];

  const BLOKLAR = [
    ['meta', 'belgenin değişkenleri: anahtar: değer'],
    ['sahne', 'etkileşimli hikâyenin bir sahnesi: ::sahne ad: tarif'],
    ['kişi', 'karakter kartı: ::kişi Ad'],
    ['not', 'kutu içinde açıklama'],
    ['uyarı', 'dikkat kutusu'],
    ['gizli', 'tıklayınca açılan içerik: ::gizli Başlık'],
    ['çekmece', 'kesilen ama saklanan metin'],
    ['özet', 'bölümün özeti, başlığın hemen altına'],
    ['kod', 'olduğu gibi gösterilen kod: ::kod js'],
    ['matematik', 'ortalanmış formül (TeX)'],
    ['tablo', 'tablo: hücreler | ile'],
    ['zaman', 'zaman çizelgesi: tarih | olay'],
    ['sütunlar', 'yan yana sütunlar, aralarında ||'],
  ];
  const RENKLER = ['kırmızı', 'turuncu', 'sarı', 'yeşil', 'mavi', 'mor', 'gri'];
  const DURUMLAR = ['taslak', 'gözden geçir', 'bitti'];

  // ------------------------------------------------------------------
  // Konumlar
  // ------------------------------------------------------------------

  function konumlar(metin) {
    const baslar = [0];
    for (let i = metin.indexOf('\n'); i !== -1; i = metin.indexOf('\n', i + 1)) baslar.push(i + 1);
    const satirBul = (yer) => {
      let lo = 0;
      let hi = baslar.length - 1;
      while (lo < hi) {
        const orta = (lo + hi + 1) >> 1;
        if (baslar[orta] <= yer) lo = orta;
        else hi = orta - 1;
      }
      return lo;
    };
    return {
      satirSayisi: baslar.length,
      yerden(yer) {
        const satir = satirBul(Math.max(0, Math.min(yer, metin.length)));
        return { satir, sutun: yer - baslar[satir] };
      },
      yere(satir, sutun) {
        if (satir >= baslar.length) return metin.length;
        const son = satir + 1 < baslar.length ? baslar[satir + 1] - 1 : metin.length;
        return Math.min(baslar[satir] + Math.max(0, sutun), son);
      },
      satirBasi: (satir) => baslar[Math.min(satir, baslar.length - 1)],
      satirSonu: (satir) => (satir + 1 < baslar.length ? baslar[satir + 1] - 1 : metin.length),
    };
  }

  // Satır numarasından (1'den) aralık: satırın başından sonuna
  function satirAraligi(k, satir) {
    const s = Math.max(0, satir - 1);
    return [k.satirBasi(s), k.satirSonu(s)];
  }

  // ------------------------------------------------------------------
  // Ana belge ve bağlam
  // ------------------------------------------------------------------

  // Yollar büyük/küçük harf ve ters bölü farkı gözetmeden karşılaştırılır (Windows)
  const yolAnahtari = (y) => String(y || '').replace(/\\/g, '/').toLowerCase();
  const ayniYol = (a, b) => !!a && !!b && yolAnahtari(a) === yolAnahtari(b);

  // dosyalar: Map(yol -> metin), yakındaki .mrk dosyaları. Döndürür: yol'u doğrudan ya da
  // dolaylı yoldan dahil eden en üstteki belgenin yolu; kimse dahil etmiyorsa null.
  function anaBelgeBul(yol, dosyalar) {
    const ebeveyn = new Map(); // çocuk anahtarı -> ebeveyn yolu
    for (const [ust, metin] of dosyalar) {
      for (const satir of String(metin || '').split('\n')) {
        const m = M.DAHIL_SATIRI.exec(satir);
        if (!m) continue;
        const cocuk = yolAnahtari(M.yol.birlestir(M.yol.dizin(ust.replace(/\\/g, '/')), m[1].trim()));
        if (!ebeveyn.has(cocuk)) ebeveyn.set(cocuk, ust);
      }
    }
    let simdiki = yol;
    const gorulen = new Set([yolAnahtari(yol)]);
    for (;;) {
      const ust = ebeveyn.get(yolAnahtari(simdiki));
      if (!ust || gorulen.has(yolAnahtari(ust))) break;
      gorulen.add(yolAnahtari(ust));
      simdiki = ust;
    }
    return ayniYol(simdiki, yol) ? null : simdiki;
  }

  // Ana belgenin ağacında yol'un kısmına odaklanan bir görünüm. Bulunamazsa null.
  // Görünümün cocuklar'ı bu dosyanın düğümleri; sahne, meta, kişi gibi şeyler ana belgeden.
  function baglam(anaBelge, yol, anaYol, anaMetin) {
    let dahil = null;
    M.gez(anaBelge.cocuklar, (d) => { if (!dahil && d.tur === 'dahil' && d.cocuklar && ayniYol(d.yol, yol)) dahil = d; });
    if (!dahil) return null;
    return Object.assign({}, anaBelge, { cocuklar: dahil.cocuklar, kok: anaBelge, odak: dahil.yol, anaYol, anaMetin: anaMetin || '' });
  }

  const kokBelge = (b) => b.kok || b;

  // Bir tanımı bu dosyanın diline çevirir: bu dosyadaysa { dosya: null, ara },
  // başka dosyadaysa { dosya, satir }
  function yerellestir(belge, t) {
    if (!t) return null;
    const buDosya = belge.odak ? ayniYol(t.dosya, belge.odak) : !t.dosya;
    if (buDosya) return { dosya: null, ara: t.ara, satir: t.satir };
    return { dosya: t.dosya || belge.anaYol, satir: t.satir || 1 };
  }

  // ------------------------------------------------------------------
  // Uyarılar
  // ------------------------------------------------------------------

  // Sadece bu dosyadakiler; dahil edilen dosyanın uyarısı onu dahil eden satıra yazılır.
  // Bağlamlı belgede (bölüm dosyası) uyarılar kitabın bütününe göre, sadece bu dosyanınkiler.
  function tanilar(belge, ayar = {}, metin = '') {
    const k = konumlar(metin);
    if (belge.odak) {
      return M.kontrol(belge.kok, ayar)
        .filter((u) => ayniYol(u.dosya, belge.odak))
        .map((u) => ({ ...u, dosya: null, ara: u.ara || satirAraligi(k, u.satir) }));
    }
    return M.kontrol(belge, ayar).map((u) => {
      if (!u.dosya) return { ...u, ara: u.ara || satirAraligi(k, u.satir) };
      // Dahil edilen dosyadaki sorun: dahil satırına "şu dosyada" diye
      let dahil = null;
      M.gez(belge.cocuklar, (d) => { if (!dahil && d.tur === 'dahil' && d.yol === u.dosya) dahil = d; });
      const yer = dahil ? dahil.ara : satirAraligi(k, 1);
      return { ...u, ara: yer, satir: dahil ? dahil.satir : 1, mesaj: `${u.dosya.split('/').pop()}:${u.satir}: ${u.mesaj}`, dosya: null };
    });
  }

  // ------------------------------------------------------------------
  // Semboller: başlıklar ağaç gibi, sahneler ve karakterler bulundukları başlığın altında
  // ------------------------------------------------------------------

  function semboller(belge) {
    const kokListe = [];
    const yigin = []; // { seviye, sembol }
    const ekle = (s, seviye) => {
      if (seviye) {
        while (yigin.length && yigin[yigin.length - 1].seviye >= seviye) yigin.pop();
      }
      const ust = yigin[yigin.length - 1];
      (ust ? ust.sembol.cocuklar : kokListe).push(s);
      if (seviye) yigin.push({ seviye, sembol: s });
    };
    const gez = (dugumler) => {
      for (const d of dugumler || []) {
        if (d.tur === 'baslik') {
          ekle({ ad: M.duzMetin(d.icerik, belge.meta) || '(başlıksız)', tur: 'baslik', ayrinti: d.durum || '', ara: d.ara, secimAra: d.ara, cocuklar: [] }, d.seviye);
        } else if (d.tur === 'blok' && d.ad === 'sahne') {
          ekle({ ad: d.kimlik || d.arg || 'sahne', tur: 'sahne', ayrinti: d.kimlik ? d.arg || '' : '', ara: d.ara, secimAra: d.ara, cocuklar: [] });
        } else if (d.tur === 'blok' && d.ad === 'kişi' && d.arg) {
          ekle({ ad: d.arg, tur: 'kisi', ayrinti: 'karakter', ara: d.ara, secimAra: d.ara, cocuklar: [] });
        } else if (d.tur === 'blok' && d.cocuklar) gez(d.cocuklar);
        else if (d.tur === 'blok' && d.sutunlar) d.sutunlar.forEach(gez);
      }
    };
    gez(belge.cocuklar);
    return kokListe;
  }

  // ------------------------------------------------------------------
  // İmlecin üstündeki şey
  // ------------------------------------------------------------------

  // Ana dosyadaki, yer'i içeren en içteki düğüm ve onun ataları
  function dugumYolu(belge, yer) {
    const yol = [];
    const ara = (x) => {
      if (Array.isArray(x)) { for (const y of x) if (ara(y)) return true; return false; }
      if (!x || typeof x !== 'object' || x.tur === 'dahil') return false;
      if (x.ara && (yer < x.ara[0] || yer > x.ara[1])) return false;
      if (x.tur && x.ara) yol.push(x);
      for (const anahtar in x) {
        if (anahtar === 'ara' || anahtar === 'meta' || anahtar === 'kisiler' || anahtar === 'tanilar' || anahtar === 'parcalar') continue;
        const v = x[anahtar];
        if (v && typeof v === 'object' && ara(v)) return true;
      }
      return !!(x.tur && x.ara);
    };
    ara(belge.cocuklar);
    return yol;
  }

  // İmlecin bulunduğu satır ve satırdaki yeri
  function satirBilgisi(metin, yer) {
    const bas = metin.lastIndexOf('\n', yer - 1) + 1;
    let son = metin.indexOf('\n', yer);
    if (son === -1) son = metin.length;
    return { bas, son, metin: metin.slice(bas, son), sutun: yer - bas };
  }

  // Seçenek satırındaki hedef ve koşulların yerleri
  function secenekParcalari(s) {
    const m = /^(\s*)->.*?(?:\s*=>\s*([^\s?]+))?((?:\s+\?!?[\p{L}\p{N}_-]+)*)\s*$/du.exec(s);
    if (!m) return null;
    const sonuc = { hedef: null, kosullar: [] };
    if (m[2]) sonuc.hedef = { ad: m[2], bas: m.indices[2][0], son: m.indices[2][1] };
    if (m[3]) {
      const re = /\?(!?)([\p{L}\p{N}_-]+)/gu;
      let k;
      while ((k = re.exec(m[3]))) {
        const bas = m.indices[3][0] + k.index;
        sonuc.kosullar.push({ ad: k[2], degil: !!k[1], bas, son: bas + k[0].length });
      }
    }
    return sonuc;
  }

  // Bir değişkenin/bayrağın tanımı: önce meta, sonra ilk bayrak satırı.
  // Döndürdüğü yer ana belgenin diliyle: { dosya (null: ana dosya), ara, satir }
  function degiskenTanimi(belge, metin, ad) {
    const kok = kokBelge(belge);
    if (ad in kok.meta) {
      // Meta ana dosyada: bölüm dosyasındaysak ana belgenin metninde aranır
      const aranan = belge.odak ? belge.anaMetin : metin;
      const re = new RegExp(`^[ \\t]*${ad.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[ \\t]*:`, 'mu');
      const m = re.exec(aranan || '');
      if (m) return { dosya: null, ara: [m.index, m.index + m[0].length], satir: aranan.slice(0, m.index).split('\n').length };
    }
    let bulunan = null;
    M.gez(kok.cocuklar, (d, dosya) => {
      if (!bulunan && d.tur === 'bayrak' && d.ad === ad) bulunan = { dosya, ara: d.ara, satir: d.satir };
    });
    return bulunan;
  }

  function degiskenDegerleri(belge, ad) {
    const kok = kokBelge(belge);
    const degerler = [];
    if (ad in kok.meta) degerler.push(`meta: ${kok.meta[ad]}`);
    M.gez(kok.cocuklar, (d) => {
      if (d.tur === 'bayrak' && d.ad === ad) degerler.push(d.deger === null ? `satır ${d.satir}: konuyor` : `satır ${d.satir}: ${d.deger}`);
    });
    return degerler;
  }

  // Tanım: { dosya: null (bu dosya) ya da yol, ara?: [baş, son], satir?: 1'den }
  // ayar.notuBul: (hedef) => yol — [[not]] bağlantıları için
  function tanim(belge, metin, yer, ayar = {}) {
    return yerellestir(belge, tanimBul(belge, metin, yer, ayar));
  }

  function tanimBul(belge, metin, yer, ayar) {
    const kok = kokBelge(belge);
    const satir = satirBilgisi(metin, yer);
    const sahneler = M.sahneler(kok);
    const sahneTanimi = (ad) => {
      let bulunan = null;
      M.gez(kok.cocuklar, (d, dosya) => {
        if (!bulunan && d.tur === 'blok' && d.ad === 'sahne' && d.kimlik === ad) bulunan = { dosya, ara: d.ara, satir: d.satir };
      });
      return bulunan;
    };

    // Seçenek satırı: hedef ya da koşul
    const sp = secenekParcalari(satir.metin);
    if (sp) {
      if (sp.hedef && satir.sutun >= sp.hedef.bas && satir.sutun <= sp.hedef.son) return sahneler.has(sp.hedef.ad) ? sahneTanimi(sp.hedef.ad) : null;
      const k = sp.kosullar.find((x) => satir.sutun >= x.bas && satir.sutun <= x.son);
      if (k) return degiskenTanimi(belge, metin, k.ad);
    }

    const yol = dugumYolu(belge, yer);
    const d = yol[yol.length - 1];
    if (!d) return null;
    if (d.tur === 'degisken') return degiskenTanimi(belge, metin, d.ad);
    if (d.tur === 'kisi' || d.tur === 'replik') {
      const ad = d.tur === 'kisi' ? d.ad : d.kisi;
      // Replikte sadece konuşanın adının üstündeyken
      if (d.tur === 'replik' && satir.sutun > satir.metin.indexOf(':')) return null;
      const kart = kok.kisiler[ad];
      if (!kart) return null;
      let dugum = null;
      M.gez(kok.cocuklar, (x, dosya) => {
        if (!dugum && x.tur === 'blok' && x.ad === 'kişi' && x.arg && M.kisiAnahtari(x.arg) === ad) dugum = { dosya, ara: x.ara, satir: x.satir };
      });
      return dugum;
    }
    if (d.tur === 'baglanti' && !d.dis && ayar.notuBul) {
      const hedef = ayar.notuBul(d.hedef);
      return hedef ? { dosya: hedef, satir: 1 } : null;
    }
    if (d.tur === 'gorsel' && !/^[a-z][a-z0-9+.-]*:/i.test(d.kaynak)) {
      return { dosya: M.yol.birlestir(M.yol.dizin(ayar.dosya || ''), d.kaynak), satir: 1 };
    }
    return null;
  }

  // Bölüm dosyasında başka dosyalara giden tanımlar ana belgenin klasörüne göre yazılır;
  // dahil satırı ve görsel gibi bu dosyaya göre olanlar zaten tam yol taşır.

  // Dahil satırı (![[x.mrk]]) ayrı ele alınır: dosya yoluna gider
  function dahilTanimi(belge, yer) {
    for (const d of belge.cocuklar) {
      if (d.tur === 'dahil' && d.ara && yer >= d.ara[0] && yer <= d.ara[1] && !d.hata) return { dosya: d.yol, satir: 1 };
    }
    return null;
  }

  // ------------------------------------------------------------------
  // Tamamlama
  // ------------------------------------------------------------------

  // Döndürür: { bas, son, ogeler: [{ etiket, ayrinti, ekle, tur }] } ya da null.
  // tur: 'sahne', 'bayrak', 'degisken', 'kisi', 'blok', 'durum', 'renk'
  function tamamla(belge, metin, yer) {
    const satir = satirBilgisi(metin, yer);
    const once = satir.metin.slice(0, satir.sutun);
    const sonra = satir.metin.slice(satir.sutun);
    const sonuc = (parca, ogeler) => (ogeler.length ? { bas: yer - parca.length, son: yer, ogeler } : null);
    let m;
    belge = kokBelge(belge); // adlar kitabın bütününden

    // Sahne adları: "=> "
    if (/^\s*->/.test(once) && (m = /=>\s*([^\s?]*)$/u.exec(once))) {
      const ogeler = [];
      for (const [ad, d] of M.sahneler(belge)) ogeler.push({ etiket: ad, ayrinti: d.arg || 'sahne', ekle: ad, tur: 'sahne' });
      return sonuc(m[1], ogeler);
    }

    // Değişken ve bayrak adları
    const adlar = () => {
      const harita = new Map();
      for (const k of Object.keys(belge.meta)) harita.set(k, `meta: ${belge.meta[k]}`);
      M.gez(belge.cocuklar, (d) => { if (d.tur === 'bayrak' && !harita.has(d.ad)) harita.set(d.ad, d.deger === null ? 'bayrak' : `bayrak: ${d.deger}`); });
      return harita;
    };
    if (/^\s*->/.test(once) && (m = /\s\?!?([\p{L}\p{N}_-]*)$/u.exec(once))) {
      return sonuc(m[1], [...adlar()].map(([ad, ayrinti]) => ({ etiket: ad, ayrinti, ekle: ad, tur: 'bayrak' })));
    }
    if ((m = /\{\$([\p{L}\p{N}_-]*)$/u.exec(once))) {
      const kapali = sonra.startsWith('}');
      return sonuc(m[1], [...adlar()].map(([ad, ayrinti]) => ({ etiket: ad, ayrinti, ekle: kapali ? ad : ad + '}', tur: 'degisken' })));
    }

    // Kişiler: kart adları ve konuşanlar
    if ((m = /(?:^|[\s(])@([\p{L}\p{N}_-]*)$/u.exec(once))) {
      const harita = new Map();
      for (const [ad, k] of Object.entries(belge.kisiler)) harita.set(ad, Object.entries(k.alanlar).map(([a, b]) => `${a}: ${b}`).join(', ') || 'karakter');
      M.gez(belge.cocuklar, (d) => { if (d.tur === 'replik' && !harita.has(d.kisi)) harita.set(d.kisi, 'konuşan'); });
      const satirBasi = /^\s*@[\p{L}\p{N}_-]*$/u.test(once);
      return sonuc(m[1], [...harita].map(([ad, ayrinti]) => ({ etiket: ad, ayrinti, ekle: ad + (satirBasi && !sonra.startsWith(':') ? ': ' : ''), tur: 'kisi' })));
    }

    // Blok adları: satır başında "::"
    if ((m = /^\s*::([\p{L}\p{N}_-]*)$/u.exec(once))) {
      return sonuc(m[1], BLOKLAR.map(([ad, ayrinti]) => ({ etiket: ad, ayrinti, ekle: ad, tur: 'blok' })));
    }

    // Bölüm durumu: başlık satırında "["
    if ((m = /^\s*={1,6}\s.*\[([^\]]*)$/u.exec(once))) {
      return sonuc(m[1], DURUMLAR.map((d) => ({ etiket: d, ayrinti: 'bölüm durumu', ekle: sonra.startsWith(']') ? d : d + ']', tur: 'durum' })));
    }

    // Renkler: "{kır"
    if ((m = /\{([\p{L}]+)$/u.exec(once)) && !sonra.includes('}')) {
      return sonuc(m[1], RENKLER.map((r) => ({ etiket: r, ayrinti: 'renk', ekle: r + ': ', tur: 'renk' })));
    }
    return null;
  }

  // ------------------------------------------------------------------
  // Üstüne gelince
  // ------------------------------------------------------------------

  // Döndürür: { ara, metin (Markdown) } ya da null
  function ustune(belge, metin, yer) {
    const satir = satirBilgisi(metin, yer);
    const sp = secenekParcalari(satir.metin);
    if (sp && sp.hedef && satir.sutun >= sp.hedef.bas && satir.sutun <= sp.hedef.son) {
      const s = M.sahneler(kokBelge(belge)).get(sp.hedef.ad);
      return {
        ara: [satir.bas + sp.hedef.bas, satir.bas + sp.hedef.son],
        metin: s ? `**sahne ${sp.hedef.ad}**${s.arg ? ` — ${s.arg}` : ''}` : `"${sp.hedef.ad}" adında bir sahne yok`,
      };
    }
    if (sp) {
      const k = sp.kosullar.find((x) => satir.sutun >= x.bas && satir.sutun <= x.son);
      if (k) {
        const d = degiskenDegerleri(belge, k.ad);
        return {
          ara: [satir.bas + k.bas, satir.bas + k.son],
          metin: `**${k.degil ? '?!' : '?'}${k.ad}**: bayrak ${k.degil ? 'yoksa' : 'varsa'} görünür\n\n${d.length ? d.join('  \n') : 'hiçbir yerde konmuyor'}`,
        };
      }
    }
    const yol = dugumYolu(belge, yer);
    const d = yol[yol.length - 1];
    if (!d) return null;
    if (d.tur === 'degisken') {
      const degerler = degiskenDegerleri(belge, d.ad);
      return { ara: d.ara, metin: `**{$${d.ad}}**\n\n${degerler.length ? degerler.join('  \n') : 'tanımlı değil'}` };
    }
    if (d.tur === 'kisi' || d.tur === 'replik') {
      const ad = d.tur === 'kisi' ? d.ad : d.kisi;
      const kart = kokBelge(belge).kisiler[ad];
      if (!kart) return null;
      const alanlar = Object.entries(kart.alanlar).map(([a, b]) => `${a}: ${b}`).join('  \n');
      return { ara: d.ara, metin: `**${kart.ad}**${alanlar ? '\n\n' + alanlar : ''}` };
    }
    if (d.tur === 'anlam') return { ara: d.ara, metin: `*${d.anlam}*` };
    if (d.tur === 'dipnot') return { ara: d.ara, metin: M.duzMetin(d.icerik, kokBelge(belge).meta) };
    if (d.tur === 'alternatif') return { ara: d.ara, metin: d.hamSecenekler.map((s, i) => `${i === 0 ? '**' + s + '**' : s}`).join('  \n') };
    if (d.tur === 'bosluk') return { ara: d.ara, metin: d.ipucu ? `sonra doldurulacak: *${d.ipucu}*` : 'sonra doldurulacak' };
    return null;
  }

  // ------------------------------------------------------------------
  // Katlama: bloklar ve başlıkların bölümleri (satır numaraları 0'dan)
  // ------------------------------------------------------------------

  function katlama(belge, metin) {
    const k = konumlar(metin);
    const araliklar = [];
    const ekle = (bas, son) => {
      const a = k.yerden(bas).satir;
      const b = k.yerden(son).satir;
      if (b > a) araliklar.push({ bas: a, son: b });
    };
    const gez = (dugumler) => {
      for (const d of dugumler || []) {
        if ((d.tur === 'blok' || d.tur === 'liste' || d.tur === 'secimler') && d.ara) ekle(d.ara[0], d.ara[1]);
        if (d.tur === 'blok' && d.cocuklar) gez(d.cocuklar);
        if (d.tur === 'blok' && d.sutunlar) d.sutunlar.forEach(gez);
      }
    };
    gez(belge.cocuklar);
    // Başlıklar: bir sonraki aynı ya da üst seviye başlığa kadar
    const basliklar = belge.cocuklar.filter((d) => d.tur === 'baslik');
    basliklar.forEach((b, i) => {
      const sonraki = basliklar.slice(i + 1).find((x) => x.seviye <= b.seviye);
      let son = sonraki ? k.satirBasi(k.yerden(sonraki.ara[0]).satir) - 1 : metin.length;
      while (son > b.ara[1] && /\s/.test(metin[son - 1] || '')) son--;
      ekle(b.ara[0], son);
    });
    return araliklar;
  }

  // ------------------------------------------------------------------
  // Renklendirme parçaları: iç içe olanları düzleştirir (en içteki kazanır), satırlara böler
  // ------------------------------------------------------------------

  // Döndürür: [[baş, son, türNo]], sıralı, çakışmasız, her biri tek satırda
  function anlamParcalari(belge, metin) {
    const p = belge.parcalar || [];
    const duz = [];
    // Yığınla gezer: bir parçanın içindeki boşluklar dıştakinin türünü alır
    const yigin = [];
    let k = 0;
    const yaz = (son) => {
      if (yigin.length && son > k) duz.push([k, son, yigin[yigin.length - 1][1]]);
      k = Math.max(k, son);
    };
    for (const [bas, son, tur] of p) {
      while (yigin.length && yigin[yigin.length - 1][0] <= bas) { yaz(yigin[yigin.length - 1][0]); yigin.pop(); }
      yaz(bas);
      k = bas;
      yigin.push([Math.min(son, yigin.length ? yigin[yigin.length - 1][0] : son), tur]);
    }
    while (yigin.length) { yaz(yigin[yigin.length - 1][0]); yigin.pop(); }

    // Satır sonlarında böl
    const sonuc = [];
    for (const [bas, son, tur] of duz) {
      const no = TURLER.indexOf(tur);
      if (no === -1) continue;
      let a = bas;
      while (a < son) {
        let nl = metin.indexOf('\n', a);
        if (nl === -1 || nl > son) nl = son;
        if (nl > a) sonuc.push([a, nl, no]);
        a = nl + 1;
      }
    }
    return sonuc;
  }

  return {
    TURLER,
    konumlar,
    tanilar,
    semboller,
    tanim: (belge, metin, yer, ayar) => dahilTanimi(belge, yer) || tanim(belge, metin, yer, ayar),
    anaBelgeBul,
    baglam,
    tamamla,
    ustune,
    katlama,
    anlamParcalari,
  };
});
