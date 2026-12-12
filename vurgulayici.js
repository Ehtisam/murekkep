// Mürekkep renklendiricisi: kaynak metni yazarken renkli göstermek için HTML'e çevirir.
//
// Kendi kuralı yoktur. Parser ayrıştırırken her işaretin yerini ve türünü not eder
// (belge.parcalar: [baş, son, tür]); burada sadece o aralıklar <span class="v-tür"> ile sarılır.
// Böylece renk ile anlam hiç ayrışmaz: parser neyi kalın sayıyorsa o kalın görünür.
//
// Editörler satır satır çalışır: satirlar() her satır için ayrı bir HTML parçası verir.

(function (kok, fabrika) {
  // Obsidian eklentisinde Murekkep aynı pakette hazır gelir; Node'da dosyadan okunur
  if (typeof module === 'object' && module.exports) module.exports = fabrika(typeof Murekkep !== 'undefined' ? Murekkep : require('./murekkep.js'));
  else kok.Vurgulayici = fabrika(kok.Murekkep);
})(typeof self !== 'undefined' ? self : this, function (Murekkep) {
  'use strict';

  const KACIS = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
  const kac = (s) => s.replace(/[&<>"]/g, (c) => KACIS[c]);

  // Metni satırlara böler ve her satırın başlangıç yerini verir
  function satirBaslari(metin) {
    const baslar = [0];
    for (let i = metin.indexOf('\n'); i !== -1; i = metin.indexOf('\n', i + 1)) baslar.push(i + 1);
    return baslar;
  }

  // Bir satırın HTML'i. parcalar: bu satırın içindeki aralıklar, satır başına göre.
  // Parçalar iç içedir: biri ötekinin içinde ya da tamamen dışında (parser öyle üretir).
  function satirHTML(s, parcalar) {
    let h = '';
    let k = 0;
    const acik = []; // açık span'lerin bitiş yerleri
    const kapat = (sinir) => {
      while (acik.length && acik[acik.length - 1] <= sinir) {
        const son = acik.pop();
        h += kac(s.slice(k, son)) + '</span>';
        k = son;
      }
    };
    for (const [bas, sonHam, tur] of parcalar) {
      kapat(bas);
      // Güvenlik: dıştakinin dışına taşan parça kırpılır
      const son = acik.length ? Math.min(sonHam, acik[acik.length - 1]) : sonHam;
      if (son <= bas) continue;
      h += kac(s.slice(k, bas)) + `<span class="v-${tur}">`;
      k = bas;
      acik.push(son);
    }
    kapat(Infinity);
    return h + kac(s.slice(k));
  }

  // Bütün metnin satırları: [html, html, ...]. parcalar verilmezse metin ayrıştırılır.
  function satirlar(metin, parcalar) {
    if (!parcalar) parcalar = Murekkep.ayristir(metin, { parcalar: true }).parcalar;
    const baslar = satirBaslari(metin);
    const satirParcalari = baslar.map(() => []);
    let n = 0;
    for (const [bas, son, tur] of parcalar) {
      while (n + 1 < baslar.length && baslar[n + 1] <= bas) n++;
      // Birden fazla satıra yayılan parça her satırda ayrı ayrı sarılır
      for (let m = n; m < baslar.length && baslar[m] < son; m++) {
        const satirSonu = m + 1 < baslar.length ? baslar[m + 1] - 1 : metin.length;
        const a = Math.max(bas, baslar[m]) - baslar[m];
        const b = Math.min(son, satirSonu) - baslar[m];
        if (b > a) satirParcalari[m].push([a, b, tur]);
      }
    }
    return baslar.map((bas, m) => {
      const son = m + 1 < baslar.length ? baslar[m + 1] - 1 : metin.length;
      const p = satirParcalari[m];
      if (p.length > 1) p.sort((x, y) => x[0] - y[0] || y[1] - x[1]);
      return satirHTML(metin.slice(bas, son), p);
    });
  }

  // Tek satırı, belgenin geri kalanından bağımsız renklendirir. Yazarken her tuşta
  // sadece değişen satır için kullanılır; belgenin tamamı biraz sonra ayrıştırılır.
  function tekSatir(s) {
    return satirHTML(s, Murekkep.ayristir(s, { parcalar: true }).parcalar);
  }

  // Bütün metni renklendirir: her satır <span class="sl">, satırlar \n ile ayrılır.
  function vurgula(metin, parcalar) {
    return satirlar(metin, parcalar).map((h) => `<span class="sl">${h}</span>`).join('\n') + '\n ';
  }

  return { satirlar, tekSatir, satirHTML, vurgula, kac };
});
