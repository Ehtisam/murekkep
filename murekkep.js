// Mürekkep, sürüm 1.0
//
// Mürekkep'in bütün bilgisi bu dosyadadır. Editör, Obsidian, Sublime, VS Code ve komut
// satırı hep bunu kullanır; kurallar başka hiçbir yerde ikinci kez yazılmaz.
//
// İki aşamada çalışır:
//   1. Blok aşaması: metni satır satır okur, her satırın ne olduğuna karar verir
//      (başlık mı, liste mi, replik mi...). Satırları gruplar: paragraf, liste, blok.
//   2. Satır içi aşaması: her satırın içini karakter karakter tarar
//      (*kalın*, [[bağlantı]], {alternatif}, >> not...).
//
// Sonuç bir ağaçtır: iç içe JavaScript nesneleri ve dizileri. Lua'daki iç içe
// tablolar gibi düşünebilirsin. Her düğümün bir `tur` alanı vardır.
//
// Ayrıştırırken üç şey daha toplanır:
//   - Konum: her düğüm `satir` (1'den başlar) ve `ara` ([baş, son) karakter aralığı) taşır.
//   - Tanılar: kapanmamış blok, bozuk seçenek gibi sorunlar (belge.tanilar).
//   - Parçalar: renklendirme için [baş, son, tür] aralıkları (istenirse, belge.parcalar).
//     Editörler renklendirmeyi bunlardan yapar; böylece renk ile anlam hiç ayrışmaz.
//
// Dışarı verilenler: ayristir, html, json, istatistik, kontrol, hikaye, oyun, sahneler,
// gez, kimlik. Hepsi aşağıda, kendi bölümünde anlatılıyor.

(function (kok, fabrika) {
  // Aynı dosya hem Node'da (require) hem tarayıcıda (<script>) çalışsın diye.
  if (typeof module === 'object' && module.exports) module.exports = fabrika();
  else kok.Murekkep = fabrika();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SURUM = '1.0';

  // ------------------------------------------------------------------
  // Yardımcılar
  // ------------------------------------------------------------------

  // \p{L} her dildeki harf, \p{N} rakam demek. Böylece ç, ğ, ı, ö, ş, ü de harf sayılır.
  const HARF = /[\p{L}\p{N}]/u;
  const harfMi = (c) => c !== undefined && HARF.test(c);
  const boslukMu = (c) => c === undefined || /\s/.test(c);

  // Sonu "y" bayrağıyla biten düzenli ifadeler (sticky) sadece lastIndex'te eşleşir.
  // Metni her seferinde kesip kopyalamadan "tam şu noktada şu var mı?" diye sormamızı sağlar.
  const AD_Y = /[\p{L}\p{N}_-]+/uy;
  const DEGISKEN_Y = /\{\$([\p{L}\p{N}_-]+)\}/uy;
  const URL_Y = /(?:https?:\/\/|www\.)[^\s<>]+/iy;

  function eslesBurada(re, s, i) {
    re.lastIndex = i;
    return re.exec(s);
  }

  // Adresin sonuna yapışan noktalamayı at: "bak: https://ornek.com." -> nokta adrese dahil değil.
  // Kapanış parantezi ancak adreste açılmamışsa atılır: .../Foo_(bar) olduğu gibi kalır.
  function urlKirp(u) {
    for (;;) {
      const c = u[u.length - 1];
      if (/[.,;:!?\]'"»]/.test(c)) { u = u.slice(0, -1); continue; }
      if (c === ')' && (u.match(/\(/g) || []).length < (u.match(/\)/g) || []).length) { u = u.slice(0, -1); continue; }
      return u;
    }
  }

  // [bas, son) aralığının başındaki ve sonundaki boşlukları atar.
  function kirp(s, bas, son) {
    while (bas < son && /\s/.test(s[bas])) bas++;
    while (son > bas && /\s/.test(s[son - 1])) son--;
    return [bas, son];
  }

  // Satırın sağdaki boşluklar atılmış uzunluğu
  function sagSon(s) {
    let son = s.length;
    while (son > 0 && /\s/.test(s[son - 1])) son--;
    return son;
  }

  // Bazı aramalar ("bu işaretin kapanışı var mı?") aynı satırda tekrar tekrar sorulur.
  // Kapanışı olmayan çok sayıda işaret olan uzun bir satırda bu, her işaret için satırın
  // sonuna kadar taramak demektir. Sonuçları satır başına bir kere hatırlarız.
  const bellek = { s: null, harita: new Map() };
  function bellekAl(s) {
    if (bellek.s !== s) { bellek.s = s; bellek.harita = new Map(); }
    return bellek.harita;
  }

  // i noktasında `...` kod parçası başlıyorsa, bittiği yeri döndürür; yoksa -1.
  function kodSonu(s, i, son) {
    let n = 0;
    while (s[i + n] === '`') n++;
    const b = bellekAl(s);
    const anahtar = '`' + n + '|' + son;
    if (b.has(anahtar) && i >= b.get(anahtar)) return -1;
    const kapanis = '`'.repeat(n);
    let k = i + n;
    while (k < son) {
      const j = s.indexOf(kapanis, k);
      if (j === -1 || j >= son) break;
      // Tam olarak n tane ters tırnak olmalı, fazlası değil.
      let m = 0;
      while (s[j + m] === '`') m++;
      if (m === n) return j + n;
      k = j + m;
    }
    b.set(anahtar, Math.min(i, b.has(anahtar) ? b.get(anahtar) : Infinity));
    return -1;
  }

  // ]] kapanışını arar (bağlantı ve görsel için), sonucu hatırlar.
  function baglantiSonu(s, ic, son) {
    const b = bellekAl(s);
    const onceki = b.get(']]');
    let j;
    if (onceki && ic >= onceki.ic && (onceki.j === -1 || onceki.j >= ic)) j = onceki.j;
    else {
      j = s.indexOf(']]', ic);
      b.set(']]', { ic, j });
    }
    return j !== -1 && j < son ? j : -1;
  }

  // Korunan bir parça (kod, [[bağlantı]], adres, kaçış) i'de başlıyorsa sonunu döndürür.
  // Kalın, italik gibi işaretlerin kapanışını ararken bu parçaların içine bakmayız;
  // yoksa https://ornek.com/ içindeki "/" italiği kapatırdı.
  function korunanSonu(s, i, son) {
    const c = s[i];
    if (c === '\\') return Math.min(i + 2, son);
    if (c === '`') return kodSonu(s, i, son);
    if (c === '[' && s[i + 1] === '[') {
      const j = baglantiSonu(s, i + 2, son);
      return j !== -1 ? j + 2 : -1;
    }
    if ((c === 'h' || c === 'H' || c === 'w' || c === 'W') && !harfMi(s[i - 1])) {
      const m = eslesBurada(URL_Y, s, i);
      if (m) return Math.min(i + urlKirp(m[0]).length, son);
    }
    return -1;
  }

  // Aralığı en üst düzeydeki ayraç karakterinden böler. Kodun, [[bağlantı]]nın ve
  // {süslü parantez}in içindeki ayraçlar sayılmaz. Tablo hücreleri ve alternatifler için.
  function ustDuzeyBol(s, bas, son, ayrac) {
    const parcalar = [];
    let derinlik = 0;
    let baslangic = bas;
    let k = bas;
    while (k < son) {
      const atla = korunanSonu(s, k, son);
      if (atla > k) { k = atla; continue; }
      const c = s[k];
      if (c === '{') derinlik++;
      else if (c === '}') derinlik = Math.max(0, derinlik - 1);
      else if (c === ayrac && derinlik === 0) {
        parcalar.push([baslangic, k]);
        baslangic = k + 1;
      }
      k++;
    }
    parcalar.push([baslangic, son]);
    return parcalar;
  }

  // Satırdaki bütün {} ve [] çiftlerini tek geçişte bulur: açılış yeri -> kapanış yeri.
  // Her açılış için ayrı ayrı satır sonuna kadar taramaktan çok daha hızlı.
  function parantezCiftleri(s) {
    const b = bellekAl(s);
    if (b.has('()')) return b.get('()');
    const ciftler = new Map();
    const suslu = [];
    const koseli = [];
    let k = 0;
    while (k < s.length) {
      const atla = korunanSonu(s, k, s.length);
      if (atla > k) { k = atla; continue; }
      const c = s[k];
      if (c === '{') suslu.push(k);
      else if (c === '}') { if (suslu.length) ciftler.set(suslu.pop(), k); }
      else if (c === '[') koseli.push(k);
      else if (c === ']') { if (koseli.length) ciftler.set(koseli.pop(), k); }
      k++;
    }
    b.set('()', ciftler);
    return ciftler;
  }

  // i'deki açılış parantezinin kapanışını bulur (iç içe parantezleri sayarak).
  function eslesenParantez(s, i, son) {
    const j = parantezCiftleri(s).get(i);
    return j !== undefined && j < son ? j : -1;
  }

  // Satır içi yorumun (;;) başladığı yer; yoksa son. Kodun ve adreslerin içindeki ;; sayılmaz.
  function yorumBasi(s, bas, son) {
    let k = bas;
    while (k < son) {
      const atla = korunanSonu(s, k, son);
      if (atla > k) { k = atla; continue; }
      if (s[k] === ';' && s[k + 1] === ';' && (k === bas || boslukMu(s[k - 1]))) return k;
      k++;
    }
    return son;
  }

  // Blok adlarının yazılışları: büyük/küçük harf ve Türkçe harf fark etmez.
  const BLOK_ADLARI = {
    cekmece: 'çekmece', ozet: 'özet', uyari: 'uyarı', kisi: 'kişi', sutunlar: 'sütunlar',
  };
  function blokAdi(ad) {
    const k = ad.toLocaleLowerCase('tr');
    return BLOK_ADLARI[k] || BLOK_ADLARI[k.replace(/ı/g, 'i')] || k;
  }

  // Yazarın kendine ait yerleri: temiz okumada hiç görünmezler.
  // Buradaki bayraklar ve seçenekler hikâyeye girmez, kelimeler sayılmaz.
  const YAZAR_BLOKLARI = new Set(['çekmece', 'özet']);
  const yazarBlokuMu = (d) => d && d.tur === 'blok' && YAZAR_BLOKLARI.has(d.ad);

  const RENKLER = { kırmızı: 'kırmızı', kirmizi: 'kırmızı', turuncu: 'turuncu', sarı: 'sarı', sari: 'sarı',
    yeşil: 'yeşil', yesil: 'yeşil', mavi: 'mavi', mor: 'mor', gri: 'gri' };

  // Türkçe binlik ayırıcıyla yazılmış sayılar da okunur: "2.500" -> 2500
  function sayiOku(s) {
    if (s === undefined || s === null) return null;
    const n = Number(String(s).trim().replace(/[.\s_]/g, '').replace(',', '.'));
    return Number.isFinite(n) && String(s).trim() !== '' ? n : null;
  }

  // Kişi adlarında boşluk yerine _ yazılır: @Yaşlı_Bekçi. Kart adı boşlukla yazılabilir.
  const kisiAnahtari = (ad) => String(ad).trim().replace(/\s+/g, '_');
  const kisiGorunen = (ad) => String(ad).replace(/_/g, ' ');

  // ------------------------------------------------------------------
  // Durum: ayrıştırma boyunca paylaşılan bilgi
  // ------------------------------------------------------------------

  // Konumlar: her satır { metin, no, bas } olarak okunur. no satır numarası (1'den),
  // bas satırın metindeki başlangıç yeri. Satır içi düğümlerin aralığı satır başına eklenir.
  function satiraGec(durum, L) {
    durum.satir = L.no;
    durum.satirBasi = L.bas;
  }

  // Renklendirme parçası ekler. bas ve son satırın içindeki yerlerdir.
  function iz(durum, bas, son, tur) {
    if (durum.parcalar && !durum.dahilDerinlik && son > bas) {
      durum.parcalar.push([durum.satirBasi + bas, durum.satirBasi + son, tur]);
    }
  }

  // Satırın içindeki [bas, son) aralığını belge aralığına çevirir
  const ara = (durum, bas, son) => [durum.satirBasi + bas, durum.satirBasi + son];

  // Tanı (uyarı) ekler. derece: 'hata', 'uyari' ya da 'bilgi'.
  function tani(durum, aralik, satir, kod, mesaj, derece = 'uyari') {
    durum.tanilar.push({ satir, ara: aralik, dosya: durum.dahilDerinlik ? durum.dosya : null, kod, mesaj, derece });
  }

  // ------------------------------------------------------------------
  // Satır içi aşaması
  // ------------------------------------------------------------------

  // Vurgu işaretleri. Uzun olanlar önce denenir ki "!!" tek "!" gibi okunmasın.
  const VURGULAR = [
    ['!!', 'vurgu'],
    ['~~', 'cizik'],
    ['*', 'kalin'],
    ['/', 'italik'],
    ['_', 'alti'],
  ];

  // Açılış kuralı: önünde harf olmayacak, arkasında boşluk olmayacak.
  // "/" daha sıkı: önünde sadece boşluk, satır başı ya da açılış parantezi/tırnak olabilir.
  // Böylece a/b, snake_case, 2*3 gibi şeyler işarete dönüşmez.
  function acilabilir(s, i, isaret) {
    const once = s[i - 1];
    const sonra = s[i + isaret.length];
    if (boslukMu(sonra) || sonra === isaret[0]) return false;
    if (isaret === '/') return once === undefined || /[\s([{"'«“‘]/.test(once);
    return !harfMi(once) && once !== isaret[0];
  }

  // Kapanış kuralı: önünde boşluk olmayacak, arkasında harf olmayacak.
  function kapanisBul(s, bas, son, isaret) {
    const b = bellekAl(s);
    const anahtar = isaret + '|' + son;
    if (b.has(anahtar) && bas >= b.get(anahtar)) return -1;
    let k = bas;
    while (k < son) {
      const atla = korunanSonu(s, k, son);
      if (atla > k) { k = atla; continue; }
      if (
        k > bas &&
        s.startsWith(isaret, k) &&
        !boslukMu(s[k - 1]) &&
        !harfMi(s[k + isaret.length]) &&
        s[k + isaret.length] !== isaret[0]
      ) return k;
      k++;
    }
    b.set(anahtar, Math.min(bas, b.has(anahtar) ? b.get(anahtar) : Infinity));
    return -1;
  }

  // $matematik$ kapanışı: önünde boşluk, arkasında harf olmayan $
  function matematikSonu(s, i, son) {
    const b = bellekAl(s);
    const anahtar = '$|' + son;
    if (b.has(anahtar) && i >= b.get(anahtar)) return -1;
    let k = i + 1;
    while (k < son) {
      if (s[k] === '\\') { k += 2; continue; }
      if (s[k] === '$' && !boslukMu(s[k - 1]) && !harfMi(s[k + 1])) return k;
      k++;
    }
    b.set(anahtar, Math.min(i, b.has(anahtar) ? b.get(anahtar) : Infinity));
    return -1;
  }

  // s satırının [bas, son) aralığını satır içi düğümlerine çevirir.
  // s her zaman satırın tamamıdır; böylece düğümlerin sütunları doğru çıkar.
  function satirIci(s, durum, bas = 0, son = s.length) {
    const cikti = [];
    let tampon = ''; // düz metni biriktirir, bir işaret gelince düğüm olarak döker
    let tamponBas = bas;

    const bosalt = (simdi) => {
      if (tampon) cikti.push({ tur: 'metin', deger: tampon, satir: durum.satir, ara: ara(durum, tamponBas, simdi) });
      tampon = '';
    };
    // Yeni bir düğüm ekler (önce biriken düz metni döker)
    const ekle = (dugum, a, b) => {
      bosalt(a);
      dugum.satir = durum.satir;
      dugum.ara = ara(durum, a, b);
      cikti.push(dugum);
      tamponBas = b;
      return dugum;
    };

    let i = bas;
    while (i < son) {
      const c = s[i];
      const once = s[i - 1];

      // \x: x'i olduğu gibi yaz
      if (c === '\\' && i + 1 < son) {
        if (!tampon) tamponBas = i;
        iz(durum, i, i + 1, 'isaret');
        tampon += s[i + 1];
        i += 2;
        continue;
      }

      // `kod`
      if (c === '`') {
        const j = kodSonu(s, i, son);
        if (j !== -1) {
          let n = 0;
          while (s[i + n] === '`') n++;
          let ic = s.slice(i + n, j - n);
          // `` `kod` `` yazımında kenardaki tek boşluklar sayılmaz
          if (ic.length > 1 && ic[0] === ' ' && ic[ic.length - 1] === ' ' && ic.trim()) ic = ic.slice(1, -1);
          iz(durum, i, j, 'kod');
          ekle({ tur: 'kod', deger: ic }, i, j);
          i = j;
          continue;
        }
      }

      // ;; yorum: satırın geri kalanı yok sayılır
      if (c === ';' && s[i + 1] === ';' && boslukMu(once)) {
        iz(durum, i, son, 'yorum');
        tampon = tampon.replace(/\s+$/, '');
        break;
      }

      // >> kenar notu, >? soru: satır sonuna kadar
      if (c === '>' && (s[i + 1] === '>' || s[i + 1] === '?') && boslukMu(once)) {
        tampon = tampon.replace(/\s+$/, '');
        const cesit = s[i + 1] === '>' ? 'not' : 'soru';
        iz(durum, i, son, cesit);
        iz(durum, i, i + 2, 'isaret');
        const [a, b] = kirp(s, i + 2, son);
        ekle({ tur: 'kenar', cesit, icerik: satirIci(s, durum, a, b) }, i, son);
        i = son;
        continue;
      }

      // ![[resim.png | açıklama]] ve [[hedef]] / [[yazı | hedef]]
      const gorselMi = c === '!' && s[i + 1] === '[' && s[i + 2] === '[';
      if (gorselMi || (c === '[' && s[i + 1] === '[')) {
        const ic = gorselMi ? i + 3 : i + 2;
        const j = baglantiSonu(s, ic, son);
        if (j !== -1) {
          const parcalar = s.slice(ic, j).split('|').map((p) => p.trim());
          iz(durum, i, j + 2, 'baglanti');
          if (gorselMi) {
            ekle({ tur: 'gorsel', kaynak: parcalar[0], aciklama: parcalar[1] || '' }, i, j + 2);
          } else {
            const hedef = parcalar.length > 1 ? parcalar[1] : parcalar[0];
            const yazi = parcalar[0];
            ekle({ tur: 'baglanti', hedef, yazi, dis: /^(https?:\/\/|www\.|mailto:)/i.test(hedef) }, i, j + 2);
          }
          i = j + 2;
          continue;
        }
      }

      // ^[dipnot]
      if (c === '^' && s[i + 1] === '[') {
        const j = eslesenParantez(s, i + 1, son);
        if (j !== -1) {
          iz(durum, i, j + 1, 'dipnot');
          iz(durum, i, i + 2, 'isaret');
          iz(durum, j, j + 1, 'isaret');
          const [a, b] = kirp(s, i + 2, j);
          ekle({ tur: 'dipnot', icerik: satirIci(s, durum, a, b) }, i, j + 1);
          i = j + 1;
          continue;
        }
      }

      // {$değişken}, {a | b | c}, {renk: metin}, {kelime = anlam}
      if (c === '{') {
        const m = eslesBurada(DEGISKEN_Y, s, i);
        if (m && i + m[0].length <= son) {
          iz(durum, i, i + m[0].length, 'degisken');
          ekle({ tur: 'degisken', ad: m[1] }, i, i + m[0].length);
          i += m[0].length;
          continue;
        }
        const j = eslesenParantez(s, i, son);
        if (j !== -1) {
          const araliklar = ustDuzeyBol(s, i + 1, j, '|');
          if (araliklar.length >= 2) {
            const kirpilmis = araliklar.map(([a, b]) => kirp(s, a, b));
            iz(durum, i, j + 1, 'alt');
            iz(durum, i, i + 1, 'isaret');
            for (let k = 0; k < araliklar.length - 1; k++) iz(durum, araliklar[k][1], araliklar[k][1] + 1, 'isaret');
            iz(durum, j, j + 1, 'isaret');
            if (kirpilmis.some(([a, b]) => a === b)) {
              tani(durum, ara(durum, i, j + 1), durum.satir, 'alternatif-bos', 'Alternatiflerden biri boş');
            }
            ekle({
              tur: 'alternatif',
              secenekler: kirpilmis.map(([a, b]) => satirIci(s, durum, a, b)),
              // Editörün seçenekleri kaynakta yer değiştirebilmesi için ham hali
              ham: s.slice(i, j + 1),
              hamSecenekler: kirpilmis.map(([a, b]) => s.slice(a, b)),
              altNo: ++durum.altSayac,
            }, i, j + 1);
            i = j + 1;
            continue;
          }

          // {kırmızı: metin} renk. Sadece bilinen renk adları; başkası düz metin kalır.
          const r = /^([\p{L}][\p{L}\p{N}_-]*):\s/u.exec(s.slice(i + 1, j));
          if (r) {
            const renk = RENKLER[r[1].toLocaleLowerCase('tr')];
            if (renk) {
              const [a, b] = kirp(s, i + 1 + r[0].length, j);
              iz(durum, i, j + 1, 'renk');
              ekle({ tur: 'renk', renk, icerik: satirIci(s, durum, a, b) }, i, j + 1);
              i = j + 1;
              continue;
            }
            tani(durum, ara(durum, i, j + 1), durum.satir, 'renk-bilinmiyor',
              `"${r[1]}" bir renk adı değil; düz metin olarak kaldı`, 'bilgi');
          }

          // {kelime = anlam} anlam notu
          const esitler = ustDuzeyBol(s, i + 1, j, '=');
          if (esitler.length === 2) {
            const [a, b] = kirp(s, esitler[0][0], esitler[0][1]);
            const [c2, d2] = kirp(s, esitler[1][0], esitler[1][1]);
            if (a < b && c2 < d2) {
              iz(durum, i, j + 1, 'anlam');
              ekle({ tur: 'anlam', icerik: satirIci(s, durum, a, b), anlam: s.slice(c2, d2) }, i, j + 1);
              i = j + 1;
              continue;
            }
          }
        }
      }

      // $matematik$: önünde harf olmayan $ açar, arkasında harf olmayan $ kapatır
      if (c === '$' && !harfMi(once) && !boslukMu(s[i + 1]) && s[i + 1] !== '$') {
        const j = matematikSonu(s, i, son);
        if (j !== -1) {
          iz(durum, i, j + 1, 'matematik');
          ekle({ tur: 'matematik', tex: s.slice(i + 1, j) }, i, j + 1);
          i = j + 1;
          continue;
        }
      }

      // ?? boşluk, ??ipucu
      if (c === '?' && s[i + 1] === '?') {
        const m = eslesBurada(AD_Y, s, i + 2);
        const n = 2 + (m ? Math.min(m[0].length, son - i - 2) : 0);
        iz(durum, i, i + n, 'bosluk');
        ekle({ tur: 'bosluk', ipucu: n > 2 ? s.slice(i + 2, i + n) : null }, i, i + n);
        i += n;
        continue;
      }

      // yalın adres: https://... ya da www....
      if ((c === 'h' || c === 'H' || c === 'w' || c === 'W') && !harfMi(once)) {
        const m = eslesBurada(URL_Y, s, i);
        if (m) {
          const adres = urlKirp(m[0]).slice(0, son - i);
          iz(durum, i, i + adres.length, 'baglanti');
          ekle({ tur: 'baglanti', hedef: adres, yazi: adres, dis: true }, i, i + adres.length);
          i += adres.length;
          continue;
        }
      }

      // #etiket ve @kişi: önünde boşluk ya da satır başı olmalı
      if ((c === '#' || c === '@') && (i === bas || once === undefined || /[\s(]/.test(once)) && harfMi(s[i + 1])) {
        const m = eslesBurada(AD_Y, s, i + 1);
        const n = Math.min(m[0].length, son - i - 1);
        const tur = c === '#' ? 'etiket' : 'kisi';
        iz(durum, i, i + 1 + n, tur);
        ekle({ tur, ad: s.slice(i + 1, i + 1 + n) }, i, i + 1 + n);
        i += 1 + n;
        continue;
      }

      // *kalın*, /italik/, _altı çizili_, !!vurgu!!, ~~çizik~~
      let vurguBulundu = false;
      for (const [isaret, tur] of VURGULAR) {
        if (!s.startsWith(isaret, i) || !acilabilir(s, i, isaret)) continue;
        const j = kapanisBul(s, i + isaret.length, son, isaret);
        if (j === -1) continue;
        const n = isaret.length;
        iz(durum, i, j + n, tur);
        iz(durum, i, i + n, 'isaret');
        const dugum = ekle({ tur, icerik: null }, i, j + n);
        dugum.icerik = satirIci(s, durum, i + n, j);
        iz(durum, j, j + n, 'isaret');
        i = j + n;
        vurguBulundu = true;
        break;
      }
      if (vurguBulundu) continue;

      // Hiçbiri değilse düz metin
      if (!tampon) tamponBas = i;
      tampon += c;
      i++;
    }

    bosalt(Math.min(i, son));
    return cikti;
  }

  // ------------------------------------------------------------------
  // Blok aşaması
  // ------------------------------------------------------------------

  const GOREV_DURUMU = { ' ': 'bekliyor', x: 'bitti', X: 'bitti', '~': 'suruyor', '-': 'iptal' };
  const BOLUM_DURUMU = /\s*\[(taslak|gözden geçir|bitti)\]$/u;
  const LISTE_SATIRI = /^(\s*)(?:([-+])|\[([ xX~-])\])\s+/;

  // Girinti genişliği: sekme iki boşluk sayılır. Seviye: iki boşluk bir seviye.
  function girintiGenisligi(s) {
    let n = 0;
    for (const c of s) {
      if (c === ' ') n++;
      else if (c === '\t') n += 2;
      else break;
    }
    return n;
  }

  // ![[dosya.mrk]] satırı (satırda tek başına)
  const DAHIL_SATIRI = /^\s*!\[\[\s*([^\]|]+?\.mrk)\s*(?:\|[^\]]*)?\]\]\s*$/u;
  // ::ad argüman (adın arkasında boşluk ya da satır sonu olmalı: ::std::cout blok değildir)
  const BLOK_ACILIS = /^(\s*)::([\p{L}\p{N}_-]+)(?:\s+(.*?))?\s*$/du;
  const BLOK_ACILIS_MI = /^\s*::[\p{L}\p{N}_-]+(?:\s|$)/u;

  // Yol yardımcıları (dahil etme için). Her zaman "/" kullanılır.
  function dizin(yol) {
    const i = yol.lastIndexOf('/');
    return i === -1 ? '' : yol.slice(0, i);
  }

  function yolBirlestir(taban, goreli) {
    const tam = (taban ? taban + '/' + goreli : goreli).replace(/\\/g, '/');
    const sonuc = [];
    for (const p of tam.split('/')) {
      if (p === '' || p === '.') continue;
      if (p === '..') sonuc.pop();
      else sonuc.push(p);
    }
    return (tam.startsWith('/') ? '/' : '') + sonuc.join('/');
  }

  // Metni satırlara böler: her satır { metin, no, bas }
  function satirlaraBol(metin) {
    const satirlar = [];
    let bas = 0;
    let no = 1;
    for (const m of String(metin).split('\n')) {
      satirlar.push({ metin: m, no: no++, bas });
      bas += m.length + 1;
    }
    return satirlar;
  }

  const metniHazirla = (metin) => String(metin == null ? '' : metin).replace(/\r\n?/g, '\n');

  // ![[dosya.mrk]] satırını okur: dosyayı bulur, ayrıştırır, çocuklarını döndürür.
  function dahilEt(kaynak, durum, L) {
    const yol = yolBirlestir(dizin(durum.dosya || ''), kaynak);
    const satirAra = [L.bas, L.bas + sagSon(L.metin)];
    const dugum = { tur: 'dahil', kaynak, yol, satir: L.no, ara: satirAra };
    const sorun = (hata, mesaj) => {
      dugum.hata = hata;
      tani(durum, satirAra, L.no, 'dahil', `${kaynak}: ${mesaj}`);
      return dugum;
    };
    if (!durum.dahilOku) return sorun('okunamıyor', 'dahil edilen dosyalar burada okunamıyor');
    if (durum.yigin.includes(yol)) return sorun('döngü', 'dosya kendini dolaylı yoldan dahil ediyor');
    if (durum.yigin.length > 32) return sorun('çok derin', 'iç içe dahil etme çok derin');

    let metin;
    try { metin = durum.dahilOku(yol); } catch (e) { metin = null; }
    if (metin === null || metin === undefined) return sorun('bulunamadı', 'dosya bulunamadı');

    // Dahil edilen dosyayı aynı durumla okuruz: karakterler, meta birleşir.
    const eski = { dosya: durum.dosya, satir: durum.satir, satirBasi: durum.satirBasi };
    durum.yigin.push(yol);
    durum.dahilDerinlik++;
    durum.dosya = yol;
    const o = { satirlar: satirlaraBol(metniHazirla(metin)), i: 0 };
    dugum.cocuklar = bloklariOku(o, durum, 0).cocuklar;
    Object.assign(durum, eski);
    durum.dahilDerinlik--;
    durum.yigin.pop();
    return dugum;
  }

  // Okuyucu: satırlar ve şu an hangi satırda olduğumuz. Bloklar iç içe okunurken
  // hepsi aynı okuyucuyu paylaşır, böylece biri bir satırı tükettiğinde diğeri bilir.
  // Döndürür: { cocuklar, kapanis }. kapanis: bloğu kapatan :: satırı (yoksa null).
  function bloklariOku(o, durum, derinlik) {
    const cikti = [];

    // Açık gruplar: art arda gelen satırlar aynı düğüme eklenir.
    let paragraf = null;
    let alinti = null;
    let secimler = null;
    let listeYigini = []; // { girinti, liste } — iç içe listeler için yığın

    const kapat = () => {
      paragraf = alinti = secimler = null;
      listeYigini = [];
    };
    // Ana belgenin en üst düzeyinde içerik başladı mı? (meta'nın yeri için)
    const ekle = (d) => {
      cikti.push(d);
      if (!durum.dahilDerinlik && derinlik === 0) durum.icerikBasladi = true;
      return d;
    };

    while (o.i < o.satirlar.length) {
      const L = o.satirlar[o.i];
      satiraGec(durum, L);
      const s = L.metin;
      const son = sagSon(s);
      const duz = s.slice(0, son).trim();
      const girinti = girintiGenisligi(s);
      const satirAra = [L.bas + girinti, L.bas + son];
      const no = L.no;
      let m;

      // Boş satır: açık grupları kapatır
      if (duz === '') { kapat(); o.i++; continue; }

      // ;; yorum satırı: hiçbir şey yapmaz, grubu da bozmaz
      if (duz.startsWith(';;')) { iz(durum, girinti, son, 'yorum'); o.i++; continue; }

      // :: tek başına: bloğu kapatır
      if (duz === '::') {
        iz(durum, girinti, son, 'blok');
        o.i++;
        if (derinlik > 0) return { cocuklar: cikti, kapanis: L };
        tani(durum, satirAra, no, 'fazla-kapanis', 'Bu :: açık olmayan bir bloğu kapatıyor');
        continue;
      }

      // Açık bir listenin maddesinden daha içeride yazılmış satır o maddenin devamıdır
      if (listeYigini.length && !LISTE_SATIRI.test(s)) {
        const ust = listeYigini[listeYigini.length - 1];
        const oge = ust.liste.ogeler[ust.liste.ogeler.length - 1];
        if (girinti > ust.girinti) {
          oge.satirlar.push(satirIci(s, durum, girinti, son));
          oge.satirNolari.push(no);
          oge.ara[1] = L.bas + son;
          o.i++;
          continue;
        }
      }

      // ![[dosya.mrk]] tek başına: başka bir dosyayı buraya dahil eder
      if ((m = DAHIL_SATIRI.exec(duz))) {
        kapat();
        iz(durum, girinti, son, 'baglanti');
        o.i++;
        ekle(dahilEt(m[1].trim(), durum, L));
        continue;
      }

      // ::ad argüman: blok açılışı
      if ((m = BLOK_ACILIS.exec(s.slice(0, son)))) {
        kapat();
        o.i++;
        const ozetIcin = o.ozetIcin;
        o.ozetIcin = null;
        const blok = blokOku(o, durum, m, L, derinlik);
        if (!blok) continue;
        // Başlığın hemen altındaki özet o başlığa aittir
        const onceki = cikti[cikti.length - 1];
        if (blok.ad === 'özet' && onceki && onceki.tur === 'baslik' && !onceki.ozet && ozetIcin === onceki) {
          onceki.ozet = blok.cocuklar;
          onceki.ozetAra = blok.ara;
          continue;
        }
        if (blok.ad === 'özet') {
          tani(durum, blok.ara, blok.satir, 'ozet-yeri', 'Özet bir başlığın hemen altına yazılır', 'bilgi');
        }
        ekle(blok);
        continue;
      }

      // = Başlık [durum] ;; yorum
      if ((m = /^(={1,6})\s+/.exec(duz))) {
        kapat();
        const isaretSon = girinti + m[1].length;
        iz(durum, girinti, isaretSon, 'isaret');
        const yorum = yorumBasi(s, girinti + m[0].length, son);
        if (yorum < son) iz(durum, yorum, son, 'yorum');
        let [icBas, icSon] = kirp(s, girinti + m[0].length, yorum);
        let bolumDurumu = null;
        const d = BOLUM_DURUMU.exec(s.slice(icBas, icSon));
        if (d) {
          bolumDurumu = d[1];
          iz(durum, icBas + d.index + d[0].indexOf('['), icSon, 'durum');
          icSon = kirp(s, icBas, icBas + d.index)[1];
        }
        iz(durum, icBas, icSon, 'baslik');
        const baslik = ekle({
          tur: 'baslik', seviye: m[1].length, durum: bolumDurumu,
          icerik: satirIci(s, durum, icBas, icSon), satir: no, ara: satirAra,
        });
        o.ozetIcin = baslik; // hemen ardından gelen ::özet buna bağlanır
        o.i++;
        continue;
      }
      o.ozetIcin = null;

      // --- ayraç
      if (/^-{3,}$/.test(duz)) {
        kapat();
        iz(durum, girinti, son, 'isaret');
        ekle({ tur: 'ayrac', satir: no, ara: satirAra });
        o.i++;
        continue;
      }

      // | alıntı
      if (/^\|(?:\s|$)/.test(duz)) {
        if (!alinti) {
          kapat();
          alinti = ekle({ tur: 'alinti', satirlar: [], satirNolari: [], satir: no, ara: [...satirAra] });
        }
        iz(durum, girinti, girinti + 1, 'isaret');
        const [a, b] = kirp(s, girinti + 1, son);
        alinti.satirlar.push(satirIci(s, durum, a, b));
        alinti.satirNolari.push(no);
        alinti.ara[1] = L.bas + son;
        o.i++;
        continue;
      }

      // - madde, + numaralı, [ ] görev
      if ((m = LISTE_SATIRI.exec(s)) && m[0].length < son) {
        if (!listeYigini.length) kapat();
        iz(durum, girinti, m[0].length, 'isaret');
        const cesit = m[2] === '-' ? 'madde' : m[2] === '+' ? 'sirali' : 'gorev';
        const oge = {
          tur: 'oge', satirlar: [satirIci(s, durum, m[0].length, son)], satirNolari: [no],
          alt: [], satir: no, ara: [...satirAra],
        };
        if (cesit === 'gorev') oge.durum = GOREV_DURUMU[m[3]];
        listeyeEkle(cikti, listeYigini, girinti, cesit, oge, ekle);
        o.i++;
        continue;
      }

      // -> seçenek => hedef ?koşul ?!koşul
      if ((m = /^(\s*)->\s*(.*?)(?:\s*=>\s*([^\s?]+))?((?:\s+\?!?[\p{L}\p{N}_-]+)*)\s*$/du.exec(s.slice(0, son)))) {
        if (!secimler) {
          kapat();
          secimler = ekle({ tur: 'secimler', ogeler: [], satir: no, ara: [...satirAra] });
        }
        const [, , , hedef, kosulMetni] = m;
        const ix = m.indices;
        iz(durum, girinti, girinti + 2, 'isaret');
        if (hedef) iz(durum, ix[2][1], ix[3][1], 'hedef');
        if (kosulMetni) iz(durum, ix[4][0], ix[4][1], 'kosul');
        const kosullar = kosulMetni
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .map((k) => ({ ad: k.replace(/^\?!?/, ''), degil: k.startsWith('?!') }));
        if (m[2].includes('=>')) {
          tani(durum, satirAra, no, 'secenek-bozuk',
            'Seçenek anlaşılmadı: => işaretinden sonra tek kelimelik bir sahne adı, sonra isteğe bağlı ?koşullar gelir');
        }
        secimler.ogeler.push({
          tur: 'secenek', icerik: satirIci(s, durum, ix[2][0], ix[2][1]), hedef: hedef || null, kosullar,
          satir: no, ara: satirAra,
        });
        secimler.ara[1] = L.bas + son;
        o.i++;
        continue;
      }

      // $bayrak ya da $ad = değer. Satırda başka $ varsa matematiktir, bayrak değil.
      if ((m = /^\$([\p{L}\p{N}_-]+)(?:\s*=\s*(.*))?$/u.exec(duz)) && !(m[2] || '').includes('$')) {
        kapat();
        iz(durum, girinti, son, 'bayrak');
        ekle({ tur: 'bayrak', ad: m[1], deger: m[2] === undefined ? null : m[2].trim(), satir: no, ara: satirAra });
        o.i++;
        continue;
      }

      // @Ad: replik
      if ((m = /^@([\p{L}\p{N}_-]+):/u.exec(duz))) {
        kapat();
        iz(durum, girinti, girinti + m[0].length, 'konusan');
        const [a, b] = kirp(s, girinti + m[0].length, son);
        ekle({ tur: 'replik', kisi: m[1], icerik: satirIci(s, durum, a, b), satir: no, ara: satirAra });
        o.i++;
        continue;
      }

      // ~ iç ses
      if (/^~\s/.test(duz)) {
        kapat();
        iz(durum, girinti, son, 'dusunce');
        iz(durum, girinti, girinti + 1, 'isaret');
        const [a, b] = kirp(s, girinti + 1, son);
        ekle({ tur: 'dusunce', icerik: satirIci(s, durum, a, b), satir: no, ara: satirAra });
        o.i++;
        continue;
      }

      // (sahne yönü)
      if (duz.length > 1 && duz[0] === '(' && duz[duz.length - 1] === ')') {
        kapat();
        iz(durum, girinti, son, 'yon');
        ekle({ tur: 'yon', icerik: satirIci(s, durum, girinti + 1, son - 1), satir: no, ara: satirAra });
        o.i++;
        continue;
      }

      // Hiçbiri değilse paragraf satırı
      if (!paragraf) {
        kapat();
        paragraf = ekle({ tur: 'paragraf', satirlar: [], satirNolari: [], satir: no, ara: [...satirAra] });
      }
      paragraf.satirlar.push(satirIci(s, durum, girinti, son));
      paragraf.satirNolari.push(no);
      paragraf.ara[1] = L.bas + son;
      o.i++;
    }

    return { cocuklar: cikti, kapanis: null };
  }

  // Liste öğesini doğru yere koyar. Yığının tepesi en derindeki açık listedir.
  function listeyeEkle(cikti, yigin, girinti, cesit, oge, ekle) {
    const sonOge = (liste) => liste.ogeler[liste.ogeler.length - 1];
    const seviye = Math.floor(girinti / 2);
    const genislet = () => { for (const y of yigin) y.liste.ara[1] = Math.max(y.liste.ara[1], oge.ara[1]); };

    // Bizden daha derindeki listeler kapandı
    while (yigin.length && yigin[yigin.length - 1].seviye > seviye) yigin.pop();

    const ust = yigin[yigin.length - 1];
    if (ust && ust.seviye === seviye && ust.liste.cesit === cesit) {
      ust.liste.ogeler.push(oge); // aynı listenin devamı
      ust.girinti = girinti;
      genislet();
      return;
    }

    const yeni = { tur: 'liste', cesit, ogeler: [oge], satir: oge.satir, ara: [...oge.ara] };
    if (ust && ust.seviye === seviye) {
      // Aynı seviyede ama başka çeşit (mesela - sonra +): yanına yeni liste
      yigin.pop();
      const ebeveyn = yigin[yigin.length - 1];
      if (ebeveyn) sonOge(ebeveyn.liste).alt.push(yeni);
      else ekle(yeni);
    } else if (ust) {
      sonOge(ust.liste).alt.push(yeni); // daha derin: son öğenin altına
    } else {
      ekle(yeni); // ilk liste
    }
    yigin.push({ seviye, girinti, liste: yeni });
    genislet();
  }

  // ::ad ile açılan bir bloğu okur. m: açılış satırının eşleşmesi, L: açılış satırı.
  // Okuyucu bloğun ilk iç satırında.
  function blokOku(o, durum, m, L, derinlik) {
    const no = L.no;
    const ad = blokAdi(m[2]);
    let arg = m[3] || '';
    const argBas = m.indices[3] ? m.indices[3][0] : 0;
    const acilisSon = sagSon(L.metin);
    iz(durum, m[1].length, m.indices[2][1], 'blok');

    // Bloğun aralığı: açılış satırından kapanış satırının sonuna kadar
    const dugumAra = (kapanis, sonSatir) => {
      const sonL = kapanis || sonSatir || L;
      return [L.bas + m[1].length, sonL.bas + sagSon(sonL.metin)];
    };
    const kapanmadi = () => tani(durum, [L.bas + m[1].length, L.bas + acilisSon], no, 'blok-kapanmadi',
      `"::${m[2]}" bloğu kapanmadı; dosyanın sonuna kadar her şey bu bloğun içinde sayıldı`);

    // Ham satırları kapanışa kadar toplar. icIceSay: içerideki ::ad satırları da sayılır,
    // böylece Mürekkep örnekleri kod bloğuna olduğu gibi yazılabilir.
    const hamTopla = (icIceSay) => {
      const satirlar = [];
      let seviye = 1;
      let kapanis = null;
      while (o.i < o.satirlar.length) {
        const S = o.satirlar[o.i++];
        const duz = S.metin.trim();
        if (duz === '::') {
          seviye--;
          if (seviye === 0) { kapanis = S; break; }
        } else if (icIceSay && BLOK_ACILIS_MI.test(duz)) {
          seviye++;
        }
        satirlar.push(S);
      }
      if (kapanis) {
        satiraGec(durum, kapanis);
        iz(durum, 0, sagSon(kapanis.metin), 'blok');
      } else kapanmadi();
      return { satirlar, kapanis, son: satirlar[satirlar.length - 1] };
    };

    const ozelIz = (S, bas, son, tur) => { satiraGec(durum, S); iz(durum, bas, son, tur); };

    if (ad === 'kod' || ad === 'matematik') {
      if (arg) iz(durum, argBas, acilisSon, 'blok');
      const h = hamTopla(ad === 'kod');
      for (const S of h.satirlar) ozelIz(S, 0, S.metin.length, ad === 'kod' ? 'kod' : 'matematik');
      const metin = h.satirlar.map((S) => S.metin).join('\n');
      const d = { tur: 'blok', ad, satir: no, ara: dugumAra(h.kapanis, h.son) };
      if (ad === 'kod') { d.dil = arg || null; d.metin = metin; } else d.tex = metin.trim();
      return d;
    }

    if (ad === 'meta') {
      const h = hamTopla(false);
      if (durum.metaGoruldu && !durum.dahilDerinlik) {
        tani(durum, dugumAra(null, null), no, 'meta-ikinci', 'Belgede tek meta bloğu olur; bu ikincisi');
      } else if (durum.icerikBasladi && !durum.dahilDerinlik) {
        tani(durum, dugumAra(null, null), no, 'meta-yeri', 'Meta belgenin başında durur');
      }
      if (!durum.dahilDerinlik) durum.metaGoruldu = true;
      for (const S of h.satirlar) {
        const mm = /^(\s*)([^:;\s][^:]*):\s*(.*)$/.exec(S.metin);
        if (!mm) continue;
        ozelIz(S, mm[1].length, mm[1].length + mm[2].length, 'degisken');
        const anahtar = mm[2].trim();
        // Dahil edilen dosyanın meta'sı ana belgedeki değerleri ezmez, eksikleri doldurur
        if (durum.dahilDerinlik && anahtar in durum.meta) continue;
        durum.meta[anahtar] = mm[3].trim();
      }
      return null; // meta ağaçta düğüm olmaz, belgenin meta alanına gider
    }

    if (ad === 'zaman') {
      const h = hamTopla(false);
      const olaylar = [];
      for (const S of h.satirlar) {
        const s = S.metin;
        const son = sagSon(s);
        const duz = s.slice(0, son).trim();
        if (!duz || duz.startsWith(';;')) { if (duz) ozelIz(S, 0, son, 'yorum'); continue; }
        satiraGec(durum, S);
        const g = girintiGenisligi(s);
        const parcalar = ustDuzeyBol(s, g, son, '|');
        let tarih = [];
        let olayAra = [g, son];
        if (parcalar.length > 1) {
          const [a, b] = kirp(s, parcalar[0][0], parcalar[0][1]);
          iz(durum, parcalar[0][1], parcalar[0][1] + 1, 'isaret');
          tarih = satirIci(s, durum, a, b);
          olayAra = kirp(s, parcalar[1][0], son);
        }
        olaylar.push({ tur: 'olay', tarih, olay: satirIci(s, durum, olayAra[0], olayAra[1]), satir: S.no, ara: [S.bas + g, S.bas + son] });
      }
      return { tur: 'blok', ad, olaylar, satir: no, ara: dugumAra(h.kapanis, h.son) };
    }

    if (ad === 'sütunlar') {
      // Ham satırları al, en üst düzeydeki || satırlarından böl, her parçayı ayrı oku
      const h = hamTopla(true);
      const gruplar = [[]];
      let seviye = 0;
      for (const S of h.satirlar) {
        const duz = S.metin.trim();
        if (seviye === 0 && duz === '||') { ozelIz(S, 0, sagSon(S.metin), 'blok'); gruplar.push([]); continue; }
        if (duz === '::') seviye = Math.max(0, seviye - 1);
        else if (BLOK_ACILIS_MI.test(duz)) seviye++;
        gruplar[gruplar.length - 1].push(S);
      }
      const sutunlar = gruplar.map((g) => (g.length ? bloklariOku({ satirlar: g, i: 0 }, durum, 0).cocuklar : []));
      return { tur: 'blok', ad, sutunlar, satir: no, ara: dugumAra(h.kapanis, h.son) };
    }

    if (ad === 'tablo') {
      const h = hamTopla(false);
      const satirlar = [];
      const satirNolari = [];
      for (const S of h.satirlar) {
        const s = S.metin;
        const son = sagSon(s);
        const duz = s.slice(0, son).trim();
        if (!duz) continue;
        if (duz.startsWith(';;')) { ozelIz(S, 0, son, 'yorum'); continue; }
        satiraGec(durum, S);
        const parcalar = ustDuzeyBol(s, girintiGenisligi(s), son, '|');
        for (let k = 0; k < parcalar.length - 1; k++) iz(durum, parcalar[k][1], parcalar[k][1] + 1, 'isaret');
        satirlar.push(parcalar.map(([a, b]) => {
          [a, b] = kirp(s, a, b);
          return satirIci(s, durum, a, b);
        }));
        satirNolari.push(S.no);
      }
      return {
        tur: 'blok', ad, baslik: satirlar[0] || [], satirlar: satirlar.slice(1),
        satir: no, satirNolari, ara: dugumAra(h.kapanis, h.son),
      };
    }

    if (ad === 'kişi') {
      // Baştaki "anahtar: değer" satırları kartın alanları; sonrası serbest metin.
      // İlk serbest satırda iki nokta varsa önüne boş satır koymak yeter.
      if (arg) iz(durum, argBas, acilisSon, 'kisi');
      const alanlar = {};
      while (o.i < o.satirlar.length) {
        const S = o.satirlar[o.i];
        const mm = /^(\s*)([\p{L}][\p{L}\p{N} _-]{0,30}?):\s+(.+)$/u.exec(S.metin);
        if (!mm || mm[2].trim() === '' || S.metin.trim() === '::') break;
        ozelIz(S, mm[1].length, mm[1].length + mm[2].length, 'degisken');
        alanlar[mm[2].trim()] = mm[3].trim();
        o.i++;
      }
      const kisiAdi = arg.trim();
      const r = bloklariOku(o, durum, derinlik + 1);
      if (!r.kapanis) kapanmadi();
      const dugum = { tur: 'blok', ad, arg: kisiAdi || null, alanlar, cocuklar: r.cocuklar, satir: no, ara: dugumAra(r.kapanis, o.satirlar[o.i - 1]) };
      if (kisiAdi) {
        const anahtar = kisiAnahtari(kisiAdi);
        if (!durum.kisiler[anahtar]) durum.kisiler[anahtar] = { ad: kisiAdi, alanlar, satir: no, dosya: durum.dahilDerinlik ? durum.dosya : null };
      }
      return dugum;
    }

    // Sahne: "ad: tarif", sadece "ad" ya da sadece "tarif"
    let kimlik;
    let tarifBas = argBas;
    if (ad === 'sahne' && arg) {
      const k = /^([\p{L}\p{N}_-]+)\s*:\s*/u.exec(arg);
      if (k) {
        kimlik = k[1];
        iz(durum, argBas, argBas + k[1].length, 'hedef');
        tarifBas = argBas + k[0].length;
        arg = arg.slice(k[0].length);
      } else if (/^[\p{L}\p{N}_-]+$/u.test(arg)) {
        kimlik = arg;
        iz(durum, argBas, argBas + arg.length, 'hedef');
        arg = '';
      }
    }

    // Diğer bütün bloklar (not, uyarı, gizli, sahne, çekmece, özet ve tanınmayanlar): içi yine Mürekkep
    satiraGec(durum, L);
    const argIcerik = arg ? satirIci(L.metin, durum, tarifBas, acilisSon) : null;
    if (arg && ad !== 'sahne') iz(durum, tarifBas, acilisSon, 'blokArg');
    const r = bloklariOku(o, durum, derinlik + 1);
    if (!r.kapanis) kapanmadi();
    const dugum = { tur: 'blok', ad, arg: arg || null, argIcerik, satir: no };
    if (kimlik) dugum.kimlik = kimlik;
    dugum.cocuklar = r.cocuklar;
    dugum.ara = dugumAra(r.kapanis, o.satirlar[o.i - 1]);
    return dugum;
  }

  // Ana giriş noktası: metni ağaca çevirir.
  // ayar.dosya: bu metnin dosya yolu (dahil etmede göreli yollar buna göre çözülür)
  // ayar.dahilOku: (yol) => metin | null. Verilmezse ![[x.mrk]] satırları "okunamıyor" olur.
  // ayar.parcalar: true ise renklendirme parçaları da toplanır (belge.parcalar).
  function ayristir(metin, ayar = {}) {
    const durum = {
      meta: {},
      kisiler: {},
      tanilar: [],
      parcalar: ayar.parcalar ? [] : null,
      satir: 0,
      satirBasi: 0,
      altSayac: 0,
      dosya: ayar.dosya ? ayar.dosya.replace(/\\/g, '/') : '',
      dahilOku: ayar.dahilOku || null,
      yigin: [],
      dahilDerinlik: 0,
      metaGoruldu: false,
      icerikBasladi: false,
    };
    if (durum.dosya) durum.yigin.push(durum.dosya);
    const o = { satirlar: satirlaraBol(metniHazirla(metin)), i: 0 };
    const { cocuklar } = bloklariOku(o, durum, 0);
    bellek.s = null; // büyük satırlar bellekte kalmasın
    const belge = {
      tur: 'belge',
      surum: SURUM,
      meta: durum.meta,
      cocuklar,
      kisiler: durum.kisiler,
      tanilar: durum.tanilar,
    };
    if (durum.parcalar) belge.parcalar = parcaSirala(durum.parcalar);
    return belge;
  }

  // Parçaları sırala: önce başlangıca göre, aynı yerde başlayanlarda dıştaki (uzun olan) önce.
  function parcaSirala(p) {
    return p
      .map((x, i) => [x, i])
      .sort((a, b) => a[0][0] - b[0][0] || b[0][1] - a[0][1] || a[1] - b[1])
      .map((x) => x[0]);
  }

  // ------------------------------------------------------------------
  // Ağacı gezmek
  // ------------------------------------------------------------------

  // Ağaçta gezilmeyen alanlar: konum ve araç bilgileri, meta, karakter listesi
  const KONUM_ALANLARI = new Set(['satir', 'satirNolari', 'ara', 'ozetAra', 'ham', 'hamSecenekler', 'altNo']);
  const ARAC_ALANLARI = new Set(['tanilar', 'parcalar']);
  const GEZILMEZ = new Set([...KONUM_ALANLARI, ...ARAC_ALANLARI, 'meta', 'kisiler']);

  // Ağacı gezer; ziyaret(dugum, dosya, yazar).
  // dosya: düğüm dahil edilen bir dosyadaysa onun yolu.
  // yazar: düğüm yazarın kendine ait bir yerde mi (çekmece, özet) — temiz okumada görünmez.
  function gezAgac(x, ziyaret, dosya = null, yazar = false) {
    if (Array.isArray(x)) { for (const y of x) gezAgac(y, ziyaret, dosya, yazar); return; }
    if (!x || typeof x !== 'object') return;
    if (x.tur) ziyaret(x, dosya, yazar);
    const altYazar = yazar || yazarBlokuMu(x);
    for (const anahtar in x) {
      if (GEZILMEZ.has(anahtar)) continue;
      gezAgac(x[anahtar], ziyaret, x.tur === 'dahil' ? x.yol : dosya, altYazar || anahtar === 'ozet');
    }
  }

  // Düğümlerdeki düz metni toplar (temiz okumadaki hali).
  function duzMetin(dugumler, meta = {}) {
    return (dugumler || [])
      .map((d) => {
        if (d.tur === 'metin' || d.tur === 'kod') return d.deger;
        if (d.tur === 'degisken') return meta[d.ad] ?? '';
        if (d.tur === 'alternatif') return duzMetin(d.secenekler[0], meta);
        if (d.tur === 'baglanti') return d.yazi;
        if (d.tur === 'kisi' || d.tur === 'etiket') return (d.tur === 'kisi' ? '@' : '#') + d.ad;
        if (d.tur === 'matematik') return d.tex;
        if (d.tur === 'cizik' || d.tur === 'kenar' || d.tur === 'dipnot') return '';
        if (d.icerik) return duzMetin(d.icerik, meta);
        return '';
      })
      .join('');
  }

  // Başlıktan bağlantı kimliği: "Liman Gecesi" -> "liman-gecesi"
  function kimlik(metin) {
    return (
      String(metin)
        .toLocaleLowerCase('tr')
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-|-$/g, '') || 'bolum'
    );
  }

  // ------------------------------------------------------------------
  // HTML çıktısı
  // ------------------------------------------------------------------

  const KACIS = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const kac = (s) => String(s).replace(/[&<>"']/g, (c) => KACIS[c]);

  // Sadece güvenli adresler: http, https, mailto ve göreli yollar. javascript: gibileri atılır.
  function guvenliAdres(a, gorsel) {
    const s = String(a || '').trim();
    const sema = /^([a-z][a-z0-9+.-]*):/i.exec(s);
    if (!sema) return s;
    const ad = sema[1].toLowerCase();
    if (ad === 'http' || ad === 'https' || ad === 'mailto') return s;
    if (gorsel && /^data:image\//i.test(s)) return s;
    if (/^[a-z]$/i.test(sema[1])) return s; // C:/... Windows yolu
    return '';
  }

  // ayar.mod: 'temiz' (varsayılan) ya da 'calisma'
  // ayar.icBaglanti: (hedef) => adres — [[not]] hedefini adrese çevirir
  // ayar.gorsel: (kaynak, dosya) => adres — görsel yolunu çözer. dosya: görsel dahil edilen bir
  //   dosyada yazıldıysa o dosyanın yolu, ana belgedeyse null (yol o dosyanın klasörüne göredir).
  // ayar.bloklar: { ad: (dugum, icHTML, argHTML, araclar) => html } — kendi blok türlerin için
  // ayar.cizim: { tur: (dugum, araclar) => html } — herhangi bir düğüm türünü başka çizmek için
  //   (ör. Sublime önizlemesi tablo ve ruby gösteremez). Ayrıca dipnotlar: (liste, araclar) => html.
  //   araclar: { satirIci, bloklar, calisma, degerler, dipnotEkle(icerik) -> no, kac }
  // ayar.konum: true ise bloklara data-satir yazılır (editör kaydırma ve tıklama için kullanır)
  // ayar.matematik: (tex, blokMu) => html — formülleri çizen fonksiyon (ör. KaTeX)
  // ayar.meta: belgenin meta'sı yerine kullanılır (bölüm dosyası kitabın meta'sıyla çizilirken)
  // ayar.degiskenler: { ad: değer } — meta'nın ve bayrakların üstüne yazılır (oynatırken o anki bayraklar)
  // ayar.dipnotlar: false ise dipnot listesi eklenmez (oynatıcı sahne sahne çizerken)
  function html(belge, ayar = {}) {
    const calisma = ayar.mod === 'calisma';
    let konum = !!ayar.konum;
    const icBaglanti = ayar.icBaglanti || ((hedef) => encodeURI(hedef));
    const gorselAdres = ayar.gorsel || ((k) => k);
    let dosya = null; // şu an çizilen düğümün dosyası (dahil edilen dosyalar için)
    const ozelBloklar = ayar.bloklar || {};
    // Değişkenler: meta, sonra belgede sırayla konan bayraklar, en üstte dışarıdan verilenler
    const degerler = Object.assign({}, ayar.meta || belge.meta);
    const disaridan = ayar.degiskenler || {};
    Object.assign(degerler, disaridan);
    const kullanilanKimlikler = new Map();
    const dipnotlar = []; // görünen dipnotlar, göründükleri sırayla

    const matematikHTML = (tex, blok) => {
      if (ayar.matematik) {
        try { return ayar.matematik(tex, blok); } catch (e) { /* aşağıdaki çiğ hale düş */ }
      }
      return `<code class="mrk-matematik-cig">${kac(tex)}</code>`;
    };

    const satirIciHTML = (dugumler) => (dugumler || []).map(dugumHTML).join('');
    const cizim = ayar.cizim || {};
    // Değiştirilen çizimlerin kullanabileceği parçalar
    const araclar = {
      satirIci: (d) => satirIciHTML(d),
      bloklar: (d) => bloklarHTML(d),
      calisma,
      degerler,
      kac,
      dipnotEkle: (icerik) => dipnotlar.push(icerik),
    };

    function dugumHTML(d) {
      if (cizim[d.tur]) return cizim[d.tur](d, araclar);
      switch (d.tur) {
        case 'metin': return kac(d.deger);
        case 'kalin': return `<strong>${satirIciHTML(d.icerik)}</strong>`;
        case 'italik': return `<em>${satirIciHTML(d.icerik)}</em>`;
        case 'alti': return `<u>${satirIciHTML(d.icerik)}</u>`;
        case 'vurgu': return `<mark>${satirIciHTML(d.icerik)}</mark>`;
        case 'kod': return `<code>${kac(d.deger)}</code>`;
        case 'cizik': return calisma ? `<del class="mrk-cizik">${satirIciHTML(d.icerik)}</del>` : '';
        case 'baglanti':
          if (d.dis) {
            const adres = /^www\./i.test(d.hedef) ? 'https://' + d.hedef : d.hedef;
            return `<a class="mrk-dis" href="${kac(guvenliAdres(adres))}">${kac(d.yazi)}</a>`;
          }
          return `<a class="mrk-ic" href="${kac(guvenliAdres(icBaglanti(d.hedef)))}" data-hedef="${kac(d.hedef)}">${kac(d.yazi)}</a>`;
        case 'gorsel': {
          const alt = d.aciklama ? ` alt="${kac(d.aciklama)}" title="${kac(d.aciklama)}"` : ' alt=""';
          return `<img class="mrk-gorsel" src="${kac(guvenliAdres(gorselAdres(d.kaynak, dosya), true))}"${alt}>`;
        }
        case 'etiket': return `<span class="mrk-etiket">#${kac(d.ad)}</span>`;
        case 'kisi': return `<span class="mrk-kisi" data-kisi="${kac(d.ad)}">@${kac(kisiGorunen(d.ad))}</span>`;
        case 'renk': return `<span class="mrk-renk mrk-renk-${kac(d.renk)}">${satirIciHTML(d.icerik)}</span>`;
        case 'anlam':
          return `<ruby class="mrk-anlam">${satirIciHTML(d.icerik)}<rp> (</rp><rt>${kac(d.anlam)}</rt><rp>)</rp></ruby>`;
        case 'matematik': return `<span class="mrk-matematik">${matematikHTML(d.tex, false)}</span>`;
        case 'dipnot': {
          dipnotlar.push(d.icerik);
          const n = dipnotlar.length;
          return `<sup class="mrk-dn"><a href="#mrk-dn-${n}" id="mrk-dnr-${n}">${n}</a></sup>`;
        }
        case 'degisken': {
          const v = degerler[d.ad];
          if (v !== undefined && v !== null) return kac(v);
          return `<span class="mrk-eksik" title="tanımlı değil">{$${kac(d.ad)}}</span>`;
        }
        case 'alternatif': {
          const ilk = satirIciHTML(d.secenekler[0]);
          if (!calisma) return ilk;
          const digerleri = d.secenekler.slice(1).map((s) => `<span class="mrk-alt-secenek">${satirIciHTML(s)}</span>`).join('');
          return `<span class="mrk-alt" data-alt-no="${d.altNo}"><span class="mrk-alt-secili">${ilk}</span><span class="mrk-alt-diger">${digerleri}</span></span>`;
        }
        case 'bosluk':
          if (calisma && d.ipucu) return `<span class="mrk-bosluk" title="sonra doldurulacak">${kac(d.ipucu)}</span>`;
          return `<span class="mrk-bosluk" title="sonra doldurulacak"></span>`;
        case 'kenar':
          if (!calisma) return '';
          return `<span class="mrk-kenar mrk-kenar-${d.cesit}">${satirIciHTML(d.icerik)}</span>`;
        default: return '';
      }
    }

    // Satırları <br> ile birleştirir; temiz modda tamamen boşalan satırları atar.
    const satirlarHTML = (satirlar) =>
      satirlar
        .map(satirIciHTML)
        .filter((s) => s.trim() !== '')
        .join('<br>\n');

    function listeHTML(liste) {
      const etiket = liste.cesit === 'sirali' ? 'ol' : 'ul';
      const sinif = liste.cesit === 'gorev' ? ' class="mrk-gorevler"' : '';
      const ogeler = liste.ogeler
        .map((oge) => {
          const alt = oge.alt.map(listeHTML).join('');
          const ic = satirlarHTML(oge.satirlar);
          const satirAttr = konum ? ` data-satir="${oge.satir}"` : '';
          if (liste.cesit === 'gorev') {
            return `<li class="mrk-gorev mrk-gorev-${oge.durum}"${satirAttr}><span class="mrk-kutu"></span>${ic}${alt}</li>`;
          }
          return `<li${satirAttr}>${ic}${alt}</li>`;
        })
        .join('');
      return `<${etiket}${sinif}>${ogeler}</${etiket}>`;
    }

    const bloklarHTML = (dugumler) => (dugumler || []).map(blokHTML).filter(Boolean).join('\n');

    // Bloğun ilk etiketine satır numarasını ekler: <p ...> -> <p data-satir="12" ...>
    function blokHTML(d) {
      const h = blokIcHTML(d);
      if (!konum || !h || !d.satir) return h;
      return h.replace(/^<([a-z0-9]+)/i, `<$1 data-satir="${d.satir}"`);
    }

    function blokIcHTML(d) {
      if (d.tur !== 'blok' && cizim[d.tur]) {
        if (d.tur === 'bayrak' && !(d.ad in disaridan)) degerler[d.ad] = d.deger === null ? '' : d.deger;
        return cizim[d.tur](d, araclar);
      }
      switch (d.tur) {
        case 'baslik': {
          let k = kimlik(duzMetin(d.icerik, degerler));
          const n = kullanilanKimlikler.get(k) || 0;
          kullanilanKimlikler.set(k, n + 1);
          if (n) k += '-' + (n + 1);
          const sinif = d.durum ? ` class="mrk-durum-${kimlik(d.durum)}"` : '';
          const rozet = calisma && d.durum ? ` <span class="mrk-durum">${kac(d.durum)}</span>` : '';
          const ozet = calisma && d.ozet ? `\n<div class="mrk-ozet">${bloklarHTML(d.ozet)}</div>` : '';
          return `<h${d.seviye} id="${kac(k)}"${sinif}>${satirIciHTML(d.icerik)}${rozet}</h${d.seviye}>${ozet}`;
        }
        case 'paragraf': {
          const ic = satirlarHTML(d.satirlar);
          return ic ? `<p>${ic}</p>` : '';
        }
        case 'alinti': return `<blockquote><p>${satirlarHTML(d.satirlar)}</p></blockquote>`;
        case 'liste': return listeHTML(d);
        case 'ayrac': return '<hr>';
        case 'replik':
          return `<p class="mrk-replik"><span class="mrk-konusan" data-kisi="${kac(d.kisi)}">${kac(kisiGorunen(d.kisi))}</span> <span class="mrk-soz">${satirIciHTML(d.icerik)}</span></p>`;
        case 'dusunce': return `<p class="mrk-dusunce">${satirIciHTML(d.icerik)}</p>`;
        case 'yon': return `<p class="mrk-yon">${satirIciHTML(d.icerik)}</p>`;
        case 'secimler': {
          const ogeler = d.ogeler
            .map((s) => {
              const hedef = calisma && s.hedef ? ` <span class="mrk-hedef">${kac(s.hedef)}</span>` : '';
              const kosul = calisma
                ? (s.kosullar || []).map((k) => ` <span class="mrk-kosul">?${k.degil ? '!' : ''}${kac(k.ad)}</span>`).join('')
                : '';
              return `<li>${satirIciHTML(s.icerik)}${hedef}${kosul}</li>`;
            })
            .join('');
          return `<ul class="mrk-secimler">${ogeler}</ul>`;
        }
        case 'bayrak': {
          // Belgede sırayla okunur: bundan sonraki {$ad} bu değeri gösterir
          if (!(d.ad in disaridan)) degerler[d.ad] = d.deger === null ? '' : d.deger;
          if (!calisma) return '';
          const deger = d.deger === null ? '' : ` = ${kac(d.deger)}`;
          return `<p class="mrk-bayrak"><code>$${kac(d.ad)}${deger}</code></p>`;
        }
        case 'dahil': {
          if (d.hata) {
            return `<div class="mrk-dahil-hata">${kac(d.kaynak)}: ${kac(d.hata)}</div>`;
          }
          // Dahil edilen dosyanın satır numaraları o dosyaya ait; karışmasın diye yazılmaz
          const eski = [konum, dosya];
          konum = false;
          dosya = d.yol;
          const ic = bloklarHTML(d.cocuklar);
          [konum, dosya] = eski;
          return `<div class="mrk-dahil" data-dosya="${kac(d.yol)}">${ic}</div>`;
        }
        case 'blok': return blokTuruHTML(d);
        default: return '';
      }
    }

    function blokTuruHTML(d) {
      // Çekmece ve özet çalışma notudur, temiz okumada hiç görünmez
      if (!calisma && yazarBlokuMu(d)) return '';
      if (ozelBloklar[d.ad]) {
        const ic = d.cocuklar ? bloklarHTML(d.cocuklar) : '';
        return ozelBloklar[d.ad](d, ic, d.argIcerik ? satirIciHTML(d.argIcerik) : '', araclar);
      }
      switch (d.ad) {
        case 'kod': {
          const dil = d.dil ? ` data-dil="${kac(d.dil)}"` : '';
          return `<pre class="mrk-kod"${dil}><code>${kac(d.metin)}</code></pre>`;
        }
        case 'matematik': return `<div class="mrk-matematik-blok">${matematikHTML(d.tex, true)}</div>`;
        case 'tablo': {
          const bas = d.baslik.map((h) => `<th>${satirIciHTML(h)}</th>`).join('');
          const govde = d.satirlar
            .map((satir) => `<tr>${satir.map((h) => `<td>${satirIciHTML(h)}</td>`).join('')}</tr>`)
            .join('');
          return `<div class="mrk-tablo"><table><thead><tr>${bas}</tr></thead><tbody>${govde}</tbody></table></div>`;
        }
        case 'zaman': {
          const olaylar = d.olaylar
            .map((o) => `<li><span class="mrk-zaman-tarih">${satirIciHTML(o.tarih)}</span><span class="mrk-zaman-olay">${satirIciHTML(o.olay)}</span></li>`)
            .join('');
          return `<ol class="mrk-zaman">${olaylar}</ol>`;
        }
        case 'sütunlar': {
          const sutunlar = d.sutunlar.map((s) => `<div class="mrk-sutun">${bloklarHTML(s)}</div>`).join('');
          return `<div class="mrk-sutunlar" style="--sutun:${d.sutunlar.length}">${sutunlar}</div>`;
        }
      }
      const ic = bloklarHTML(d.cocuklar);
      const arg = d.argIcerik ? satirIciHTML(d.argIcerik) : '';
      switch (d.ad) {
        case 'gizli': return `<details class="mrk-gizli"><summary>${arg || 'Gizli'}</summary>${ic}</details>`;
        case 'sahne': {
          const ad = calisma && d.kimlik ? `<span class="mrk-sahne-adi">${kac(d.kimlik)}</span>` : '';
          const yer = arg || ad ? `<header class="mrk-sahne-yer">${ad}${arg}</header>` : '';
          const kimlikAttr = d.kimlik ? ` id="sahne-${kac(d.kimlik)}" data-sahne="${kac(d.kimlik)}"` : '';
          return `<section class="mrk-sahne"${kimlikAttr}>${yer}${ic}</section>`;
        }
        case 'kişi': {
          const alanlar = Object.entries(d.alanlar || {})
            .map(([k, v]) => `<dt>${kac(k)}</dt><dd>${kac(v)}</dd>`)
            .join('');
          const adi = d.arg ? `<div class="mrk-kisi-adi">${kac(d.arg)}</div>` : '';
          return `<aside class="mrk-kisi-karti" data-kisi="${kac(kisiAnahtari(d.arg || ''))}">${adi}${alanlar ? `<dl>${alanlar}</dl>` : ''}${ic}</aside>`;
        }
        case 'çekmece': return `<div class="mrk-blok mrk-cekmece"><div class="mrk-blok-baslik">çekmece</div>${ic}</div>`;
        case 'özet': return `<div class="mrk-ozet">${ic}</div>`;
      }
      const baslik = arg ? `<div class="mrk-blok-baslik">${arg}</div>` : '';
      return `<div class="mrk-blok mrk-blok-${kac(kimlik(d.ad))}" data-blok="${kac(d.ad)}">${baslik}${ic}</div>`;
    }

    let govde = bloklarHTML(belge.cocuklar);

    if (dipnotlar.length && ayar.dipnotlar !== false && cizim.dipnotlar) {
      govde += '\n' + cizim.dipnotlar(dipnotlar, araclar);
    } else if (dipnotlar.length && ayar.dipnotlar !== false) {
      // Dipnotun içinde dipnot olabilir; liste büyürken de okumaya devam ederiz
      const ogeler = [];
      for (let i = 0; i < dipnotlar.length; i++) {
        ogeler.push(`<li id="mrk-dn-${i + 1}">${satirIciHTML(dipnotlar[i])} <a href="#mrk-dnr-${i + 1}">↩</a></li>`);
      }
      govde += `\n<ol class="mrk-dipnotlar">${ogeler.join('')}</ol>`;
    }

    return `<article class="mrk mrk-${calisma ? 'calisma' : 'temiz'}">\n${govde}\n</article>`;
  }

  // Tek başına açılabilen bir HTML sayfası: başlık, stil ve html() çıktısı.
  // Komut satırı ve editörün "HTML indir" düğmesi bunu kullanır.
  function sayfa({ baslik, css, govde, dil }) {
    return `<!doctype html>
<html lang="${kac(dil || 'tr')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Mürekkep ${SURUM}">
<title>${kac(baslik || 'Mürekkep')}</title>
<style>
${css || ''}
</style>
</head>
<body>
${govde}
</body>
</html>
`;
  }

  // ------------------------------------------------------------------
  // JSON
  // ------------------------------------------------------------------

  // Konum ve araç bilgileri (satır numaraları, aralıklar, tanılar, renklendirme parçaları)
  // editörler içindir. JSON'da varsayılan olarak çıkarılır; oyun motorları için gürültü olur.
  function json(belge, ayar = {}) {
    const ayikla = ayar.konum
      ? (anahtar, deger) => (anahtar === 'parcalar' ? undefined : deger)
      : (anahtar, deger) => (KONUM_ALANLARI.has(anahtar) || ARAC_ALANLARI.has(anahtar) ? undefined : deger);
    return JSON.stringify(belge, ayikla, 2);
  }

  // ------------------------------------------------------------------
  // İstatistik
  // ------------------------------------------------------------------

  const kelimeSay = (s) => String(s).split(/\s+/).filter((w) => HARF.test(w)).length;

  // Özet bloklarının düz metni (pano kartları için)
  function ozetMetni(bloklar, meta) {
    const parcalar = [];
    for (const d of bloklar) {
      if (d.satirlar) parcalar.push(d.satirlar.map((s) => duzMetin(s, meta)).join(' '));
      else if (d.icerik) parcalar.push(duzMetin(d.icerik, meta));
    }
    return parcalar.join(' ').trim();
  }

  // Temiz okumadaki kelime sayısı, bölümler ve yazma süreci sayaçları.
  // ayar.bugun: Date — son tarihe kaç gün kaldığını hesaplamak için (varsayılan: şimdi)
  function istatistik(belge, ayar = {}) {
    const sonuc = {
      kelime: 0,
      hedef: sayiOku(belge.meta.hedef),
      son: belge.meta.son || null,
      kalanGun: null,
      gunluk: null,
      notlar: 0,
      sorular: 0,
      bosluklar: 0,
      cizikler: 0,
      alternatifler: 0,
      cekmeceler: 0,
      bolumler: [],
    };

    let bolum = null; // şu an içinde bulunulan bölüm; kelimeleri ona da yazılır
    const say = (n) => {
      sonuc.kelime += n;
      if (bolum) bolum.kelime += n;
    };

    // Ağacı gezer. sayilir: bu kısım temiz okumada görünüyor mu?
    function gez(x, sayilir, dosya) {
      if (Array.isArray(x)) { x.forEach((y) => gez(y, sayilir, dosya)); return; }
      if (!x || typeof x !== 'object') return;

      switch (x.tur) {
        case 'metin':
          if (sayilir) say(kelimeSay(x.deger));
          return;
        case 'kod':
          if (sayilir) say(kelimeSay(x.deger));
          return;
        case 'degisken':
          if (sayilir && belge.meta[x.ad]) say(kelimeSay(belge.meta[x.ad]));
          return;
        case 'cizik': sonuc.cizikler++; gez(x.icerik, false, dosya); return;
        case 'kenar':
          if (x.cesit === 'soru') { sonuc.sorular++; if (bolum) bolum.acik++; } else { sonuc.notlar++; if (bolum) bolum.notlar++; }
          gez(x.icerik, false, dosya);
          return;
        case 'bosluk': sonuc.bosluklar++; if (bolum) bolum.acik++; return;
        case 'alternatif':
          sonuc.alternatifler++;
          x.secenekler.forEach((s, i) => gez(s, sayilir && i === 0, dosya));
          return;
        case 'baslik':
          bolum = {
            seviye: x.seviye, metin: duzMetin(x.icerik, belge.meta), durum: x.durum, kelime: 0, acik: 0, notlar: 0,
            satir: x.satir, dosya,
            ozet: x.ozet ? ozetMetni(x.ozet, belge.meta) : null,
          };
          sonuc.bolumler.push(bolum);
          gez(x.icerik, sayilir, dosya);
          if (x.ozet) gez(x.ozet, false, dosya);
          return;
        case 'matematik':
        case 'bayrak':
          return;
        case 'dahil':
          gez(x.cocuklar, sayilir, x.yol);
          return;
        case 'blok':
          if (x.ad === 'kod' || x.ad === 'matematik') return;
          // Çekmece, özet ve karakter kartları metnin parçası değil, kelime sayısına girmez
          if (x.ad === 'çekmece') sonuc.cekmeceler++;
          if (yazarBlokuMu(x) || x.ad === 'kişi') {
            gez(x.cocuklar, false, dosya);
            return;
          }
          break;
      }
      for (const anahtar in x) {
        if (!GEZILMEZ.has(anahtar)) gez(x[anahtar], sayilir, dosya);
      }
    }

    gez(belge.cocuklar, true, null);

    // Son tarih: "son: 2026-11-30" -> kaç gün kaldı, günde kaç kelime gerekiyor
    const t = sonuc.son && /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(sonuc.son).trim());
    if (t) {
      const bugun = ayar.bugun ? new Date(ayar.bugun) : new Date();
      bugun.setHours(0, 0, 0, 0);
      const son = new Date(Number(t[1]), Number(t[2]) - 1, Number(t[3]));
      sonuc.kalanGun = Math.round((son - bugun) / 86400000) + 1; // bugün de sayılır
      if (sonuc.hedef && sonuc.kalanGun > 0) {
        sonuc.gunluk = Math.max(0, Math.ceil((sonuc.hedef - sonuc.kelime) / sonuc.kalanGun));
      }
    }
    return sonuc;
  }

  // ------------------------------------------------------------------
  // Etkileşimli hikâye
  // ------------------------------------------------------------------

  // Belgedeki sahneleri adlarıyla döndürür (dahil edilen dosyalardakiler de).
  function sahneler(belge) {
    const harita = new Map();
    gezAgac(belge.cocuklar, (d) => {
      if (d.tur === 'blok' && d.ad === 'sahne' && d.kimlik && !harita.has(d.kimlik)) harita.set(d.kimlik, d);
    });
    return harita;
  }

  // Bir sahnenin içindekileri ayırır: okunan içerik, seçenekler, bayraklar.
  // Yazarın kendine ait yerlerindeki (çekmece, özet) bayrak ve seçenekler sayılmaz.
  // İç içe sahneler kendi başlarına sahnedir, içleri dıştakine katılmaz.
  function sahneyiAyir(sahne) {
    const secenekler = [];
    const bayraklar = [];
    const topla = (dugumler) => {
      for (const d of dugumler || []) {
        if (d.tur === 'secimler') secenekler.push(...d.ogeler);
        else if (d.tur === 'bayrak') bayraklar.push(d);
        else if (d.tur === 'blok' && d.ad === 'sahne') continue;
        else if (yazarBlokuMu(d)) continue;
        else if (d.tur === 'dahil') topla(d.cocuklar);
        else if (d.tur === 'blok') { topla(d.cocuklar); if (d.sutunlar) d.sutunlar.forEach(topla); }
      }
    };
    topla(sahne.cocuklar);
    return { secenekler, bayraklar };
  }

  // Hikâye modeli: oyun motorlarının (Godot) okuyacağı sade veri.
  // Kurallar:
  //   - Hikâye belgedeki ilk sahneden başlar.
  //   - Seçeneğin hedefi yoksa sıradaki sahneye gider.
  //   - Görünen seçeneği olmayan sahne sondur.
  //   - Sahneye girilince içindeki bayraklar sırayla konur.
  //   - ?ad koşulu bayrak (ya da meta değişkeni) varsa sağlanır, ?!ad yoksa.
  function hikaye(belge) {
    const liste = [];
    gezAgac(belge.cocuklar, (d, dosya, yazar) => {
      if (!yazar && d.tur === 'blok' && d.ad === 'sahne') liste.push({ dugum: d, dosya });
    });
    const noBul = new Map();
    liste.forEach((s, i) => { if (s.dugum.kimlik && !noBul.has(s.dugum.kimlik)) noBul.set(s.dugum.kimlik, i); });

    const sahneListesi = liste.map(({ dugum, dosya }, i) => {
      const { secenekler, bayraklar } = sahneyiAyir(dugum);
      return {
        no: i,
        kimlik: dugum.kimlik || null,
        tarif: dugum.arg || null,
        dosya,
        satir: dugum.satir,
        icerik: dugum.cocuklar.filter((d) => d.tur !== 'secimler' && d.tur !== 'bayrak'),
        bayraklar: bayraklar.map((b) => ({ ad: b.ad, deger: b.deger })),
        secenekler: secenekler.map((o) => {
          let hedefNo = null;
          if (o.hedef) hedefNo = noBul.has(o.hedef) ? noBul.get(o.hedef) : null;
          else if (i + 1 < liste.length) hedefNo = i + 1;
          return {
            metin: duzMetin(o.icerik, belge.meta),
            icerik: o.icerik,
            hedef: o.hedef,
            hedefNo,
            kosullar: o.kosullar,
            satir: o.satir,
          };
        }),
      };
    });
    return { surum: SURUM, meta: belge.meta, baslangic: sahneListesi.length ? 0 : null, sahneler: sahneListesi };
  }

  // Oynatıcı: hikâyeyi adım adım yürütür. Editör ve oyun motorları aynı kuralları kullanır.
  //   const o = Murekkep.oyun(belge);
  //   o.sahne            -> şu anki sahne (hikaye() modelindeki gibi) ya da null
  //   o.secenekler()     -> görünen seçenekler: [{ no, metin, ... }]
  //   o.sec(no)          -> o seçeneği seçer
  //   o.geri()           -> bir önceki adıma döner
  //   o.basaDon()        -> en baştan başlar
  //   o.bayraklar        -> { ad: değer } (meta değişkenleri dahil)
  //   o.html(ayar)       -> şu anki sahnenin HTML'i (bayraklar {$ad} olarak yerine konur)
  function oyun(belge) {
    const h = hikaye(belge);
    let sahneNo = null;
    let bayraklar = {};
    const gecmis = [];

    const gir = (no) => {
      sahneNo = no;
      if (no === null) return;
      for (const b of h.sahneler[no].bayraklar) bayraklar[b.ad] = b.deger === null ? '' : b.deger;
    };
    const kosulTamam = (k) => (k.degil ? !(k.ad in bayraklar) : k.ad in bayraklar);

    const o = {
      hikaye: h,
      get sahne() { return sahneNo === null ? null : h.sahneler[sahneNo]; },
      get bayraklar() { return Object.assign({}, bayraklar); },
      get adim() { return gecmis.length; },
      secenekler() {
        if (sahneNo === null) return [];
        return h.sahneler[sahneNo].secenekler
          .map((s, no) => Object.assign({ no }, s))
          .filter((s) => s.kosullar.every(kosulTamam));
      },
      get bitti() { return sahneNo === null || o.secenekler().length === 0; },
      sec(no) {
        const s = h.sahneler[sahneNo] && h.sahneler[sahneNo].secenekler[no];
        if (!s || !s.kosullar.every(kosulTamam)) return false;
        gecmis.push({ sahneNo, bayraklar: Object.assign({}, bayraklar), secim: no });
        gir(s.hedefNo);
        return true;
      },
      geri() {
        const g = gecmis.pop();
        if (!g) return false;
        sahneNo = g.sahneNo;
        bayraklar = g.bayraklar;
        return true;
      },
      // Seçenek olmadan bir sahneye atlar (editörde "şu sahneden oynat" için)
      git(no) {
        if (!h.sahneler[no]) return false;
        gecmis.push({ sahneNo, bayraklar: Object.assign({}, bayraklar), secim: null });
        gir(no);
        return true;
      },
      basaDon() {
        gecmis.length = 0;
        bayraklar = Object.assign({}, belge.meta);
        gir(h.baslangic);
      },
      html(ayar = {}) {
        const s = o.sahne;
        if (!s) return '';
        const parca = { tur: 'belge', meta: belge.meta, kisiler: belge.kisiler, cocuklar: s.icerik };
        return html(parca, Object.assign({}, ayar, { degiskenler: o.bayraklar }));
      },
    };
    o.basaDon();
    return o;
  }

  // ------------------------------------------------------------------
  // Kontrol: ayrıştırma tanıları ve belgenin bütününe bakan uyarılar
  // ------------------------------------------------------------------

  // Döndürür: [{ satir, ara, dosya, kod, mesaj, derece }], önce ana dosya, sonra satır sırasıyla.
  // ayar.dosyaVar: (yol) => bool — verilirse görsellerin varlığı da kontrol edilir.
  function kontrol(belge, ayar = {}) {
    const uyarilar = (belge.tanilar || []).slice();
    const ekle = (d, dosya, kod, mesaj, derece = 'uyari') =>
      uyarilar.push({ satir: d.satir, ara: d.ara, dosya, kod, mesaj, derece });

    const sahneYerleri = new Map(); // ad -> [düğüm, dosya]
    const tanimlilar = new Set(Object.keys(belge.meta));
    const secenekler = [];
    const degiskenler = [];
    const gorseller = [];

    gezAgac(belge.cocuklar, (d, dosya, yazar) => {
      if (d.tur === 'blok' && d.ad === 'sahne' && d.kimlik) {
        if (!sahneYerleri.has(d.kimlik)) sahneYerleri.set(d.kimlik, []);
        sahneYerleri.get(d.kimlik).push([d, dosya]);
      } else if (d.tur === 'bayrak' && !yazar) tanimlilar.add(d.ad);
      else if (d.tur === 'secimler') d.ogeler.forEach((o) => secenekler.push([o, dosya]));
      else if (d.tur === 'degisken') degiskenler.push([d, dosya]);
      else if (d.tur === 'gorsel') gorseller.push([d, dosya]);
    });

    for (const [ad, yerler] of sahneYerleri) {
      if (yerler.length > 1) {
        for (const [d, dosya] of yerler) ekle(d, dosya, 'sahne-cift', `"${ad}" adında birden fazla sahne var`);
      }
    }
    for (const [o, dosya] of secenekler) {
      if (o.hedef && !sahneYerleri.has(o.hedef)) ekle(o, dosya, 'sahne-yok', `"${o.hedef}" adında bir sahne yok`);
      for (const k of o.kosullar || []) {
        if (!tanimlilar.has(k.ad)) ekle(o, dosya, 'bayrak-yok', `"${k.ad}" bayrağı hiçbir yerde konmuyor`);
      }
    }
    for (const [d, dosya] of degiskenler) {
      if (!tanimlilar.has(d.ad)) ekle(d, dosya, 'degisken-yok', `{$${d.ad}} tanımlı değil`);
    }

    // Hiçbir seçeneğin gitmediği sahneler (başlangıç sahnesi hariç)
    const h = hikaye(belge);
    if (h.sahneler.length > 1) {
      const ulasilan = new Set([h.baslangic]);
      const kuyruk = [h.baslangic];
      while (kuyruk.length) {
        for (const s of h.sahneler[kuyruk.shift()].secenekler) {
          if (s.hedefNo !== null && !ulasilan.has(s.hedefNo)) { ulasilan.add(s.hedefNo); kuyruk.push(s.hedefNo); }
        }
      }
      for (const s of h.sahneler) {
        if (!ulasilan.has(s.no)) {
          const ad = s.kimlik ? `"${s.kimlik}" sahnesine` : 'Bu sahneye';
          uyarilar.push({ satir: s.satir, ara: null, dosya: s.dosya, kod: 'sahne-ulasilmaz', mesaj: `${ad} hiçbir yoldan ulaşılmıyor`, derece: 'bilgi' });
        }
      }
    }

    if (ayar.dosyaVar) {
      for (const [d, dosya] of gorseller) {
        if (!d.kaynak || /^[a-z][a-z0-9+.-]*:/i.test(d.kaynak)) continue;
        const yol = yolBirlestir(dizin(dosya || ayar.dosya || ''), d.kaynak);
        let var_ = true;
        try { var_ = ayar.dosyaVar(yol); } catch (e) { /* bilinmiyorsa uyarma */ }
        if (!var_) ekle(d, dosya, 'gorsel-yok', `${d.kaynak}: görsel bulunamadı`);
      }
    }

    uyarilar.sort((a, b) => (a.dosya || '').localeCompare(b.dosya || '') || a.satir - b.satir);
    return uyarilar;
  }

  return {
    surum: SURUM,
    ayristir,
    html,
    sayfa,
    json,
    istatistik,
    kontrol,
    hikaye,
    oyun,
    sahneler,
    gez: gezAgac,
    duzMetin,
    kimlik,
    kac,
    kisiGorunen,
    kisiAnahtari,
    yazarBlokuMu,
    // Dahil edilen dosyaları önceden okuması gereken araçlar için (ör. Obsidian eklentisi)
    yol: { dizin, birlestir: yolBirlestir },
    DAHIL_SATIRI,
    BOLUM_DURUMU,
    // Satır başı kalıpları: editörler Enter'da listeyi sürdürmek için kullanır
    LISTE_SATIRI,
    ALINTI_SATIRI: /^(\s*)\|(?:\s|$)/,
  };
});
