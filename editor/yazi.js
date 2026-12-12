// Yazı alanı: renkli katmanlar, geri alma, klavye, bul/değiştir, satıra git.

'use strict';

// ====================================================================
// Renkli katman (#vurgu): her satır bir <div class="sl">
// ====================================================================

let satirMetinleri = []; // ekrandaki satırların metni
let satirHTMLleri = []; // ekrandaki satırların HTML'i
const sablon = document.createElement('template');

function satirElemanlari(htmlListesi) {
  sablon.innerHTML = htmlListesi.map((h) => `<div class="sl">${h}</div>`).join('');
  return sablon.content;
}

// [a, b) aralığındaki satır elemanlarını yenileriyle değiştirir
function satirlariDegistir(a, b, htmlListesi) {
  const cocuklar = vurgu.children;
  const sonraki = cocuklar[b] || null;
  for (let k = b - 1; k >= a; k--) cocuklar[k].remove();
  vurgu.insertBefore(satirElemanlari(htmlListesi), sonraki);
}

// Bütün katmanı baştan kurar (dosya açılınca)
function yaziyiKur(parcalar) {
  satirMetinleri = kaynak.value.split('\n');
  satirHTMLleri = Vurgulayici.satirlar(kaynak.value, parcalar);
  vurgu.textContent = '';
  vurgu.appendChild(satirElemanlari(satirHTMLleri));
  taniSatirlari = new Map();
  isaretleriCiz();
  katmanlariHizala();
}

// Her tuşta: sadece değişen satırlar, belgenin geri kalanına bakmadan renklendirilir.
// Blok içi (::kod gibi) bağlamı bilmez; biraz sonra gelen tam ayrıştırma düzeltir.
function hizliGuncelle() {
  const yeni = kaynak.value.split('\n');
  const eski = satirMetinleri;
  let a = 0;
  while (a < eski.length && a < yeni.length && eski[a] === yeni[a]) a++;
  let b = 0;
  while (b < eski.length - a && b < yeni.length - a && eski[eski.length - 1 - b] === yeni[yeni.length - 1 - b]) b++;
  const degisen = yeni.slice(a, yeni.length - b);
  const html = degisen.map((s, k) => {
    if (degisen.length > 60) return kac(s);
    // Kod bloğunun içindeki satır kod olarak kalsın
    const onceki = satirHTMLleri[a + k];
    const ham = onceki && degisen.length === eski.length - a - b && /^<span class="v-(kod|matematik)">/.exec(onceki);
    if (ham) return `<span class="v-${ham[1]}">${kac(s)}</span>`;
    return Vurgulayici.tekSatir(s);
  });
  if (html.length === eski.length - a - b) {
    // Satır sayısı değişmedi (çoğu tuş vuruşu): elemanları yerinde güncelle, sökme-takma pahalı
    const cocuklar = vurgu.children;
    html.forEach((h, k) => { cocuklar[a + k].innerHTML = h; });
  } else {
    satirlariDegistir(a, eski.length - b, html);
  }
  satirHTMLleri.splice(a, eski.length - a - b, ...html);
  satirMetinleri = yeni;
  // Uyarı çizgileri ve bulunanlar artık kaymış olabilir; yeniden ayrıştırılana kadar gizle
  isaret.style.visibility = 'hidden';
}

// Tam ayrıştırmadan sonra: renkleri ve uyarılı satırları günceller (sadece değişen satırlara dokunur)
let taniSatirlari = new Map(); // satır no -> derece
function renkleriUygula(belge) {
  const html = Vurgulayici.satirlar(kaynak.value, belge.parcalar);
  if (html.length !== satirHTMLleri.length) {
    yaziyiKur(belge.parcalar);
  } else {
    const cocuklar = vurgu.children;
    for (let k = 0; k < html.length; k++) {
      if (html[k] !== satirHTMLleri[k]) cocuklar[k].innerHTML = html[k];
    }
    satirHTMLleri = html;
  }
  satirMetinleri = kaynak.value.split('\n');

  // Uyarılı satırların numarası renklenir
  const yeni = new Map();
  const sira = { hata: 3, uyari: 2, bilgi: 1 };
  for (const u of durum.uyarilar) {
    if (u.dosya || !u.satir) continue;
    if (!yeni.has(u.satir) || sira[u.derece] > sira[yeni.get(u.satir)]) yeni.set(u.satir, u.derece);
  }
  taniSatirlari = yeni;
  isaretleriCiz();
  katmanlariHizala();
}

function katmanlariHizala() {
  vurgu.scrollTop = kaynak.scrollTop;
  isaret.scrollTop = kaynak.scrollTop;
  numaralariIste();
}

// --------------------------------------------------------------------
// Satır numaraları: sadece ekranda görünen satırlar, kare başına bir kez
// --------------------------------------------------------------------

const numaralar = $('numaralar');
let imlecSatiri = 0;
let numaraBekliyor = false;

function numaralariIste() {
  if (numaraBekliyor) return;
  numaraBekliyor = true;
  requestAnimationFrame(() => {
    numaraBekliyor = false;
    numaralariCiz();
  });
}

function numaralariCiz() {
  const satirlar = vurgu.children;
  if (!satirlar.length || !vurgu.clientHeight) { numaralar.textContent = ''; return; }
  const ust = vurgu.scrollTop;
  const alt = ust + vurgu.clientHeight;
  // İlk görünen satırı ikili aramayla bul
  let lo = 0;
  let hi = satirlar.length - 1;
  while (lo < hi) {
    const orta = (lo + hi) >> 1;
    if (satirlar[orta].offsetTop + satirlar[orta].offsetHeight < ust) lo = orta + 1;
    else hi = orta;
  }
  numaralar.style.width = getComputedStyle(vurgu).paddingLeft;
  let h = '';
  for (let k = lo; k < satirlar.length; k++) {
    const y = satirlar[k].offsetTop - ust;
    if (y > alt - ust) break;
    const n = k + 1;
    const sinif = (n === imlecSatiri ? 'imlec ' : '') + (taniSatirlari.has(n) ? 't-' + taniSatirlari.get(n) : '');
    h += `<span${sinif ? ` class="${sinif.trim()}"` : ''} style="top:${y}px">${n}</span>`;
  }
  numaralar.innerHTML = h;
}

function imlecSatiriniIsaretle(zorla) {
  const n = kaynak.value.slice(0, kaynak.selectionStart).split('\n').length;
  if (n === imlecSatiri && !zorla) return;
  imlecSatiri = n;
  numaralariIste();
}

// ====================================================================
// İşaret katmanı (#isaret): bulunanlar ve uyarı çizgileri
// ====================================================================

// Aralıkları ([baş, son, sınıf]) satır satır, metinle aynı kırılacak şekilde çizer.
function isaretleriCiz() {
  const araliklar = [];
  if (bul.acik && bul.mod !== 'git') {
    bul.eslesmeler.forEach(([a, b], i) => araliklar.push([a, b, i === bul.secili ? 'i-bulunan secili' : 'i-bulunan']));
  }
  for (const u of durum.uyarilar) {
    if (u.dosya || !u.ara || u.ara[1] <= u.ara[0]) continue;
    araliklar.push([u.ara[0], u.ara[1], u.derece === 'bilgi' ? 'i-tani-bilgi' : 'i-tani']);
  }
  isaret.style.visibility = '';
  if (!araliklar.length) { isaret.textContent = ''; return; }

  const metin = kaynak.value;
  const olaylar = [];
  for (const [a, b, sinif] of araliklar) {
    if (a >= metin.length) continue;
    olaylar.push([a, 1, sinif], [Math.min(b, metin.length), -1, sinif]);
  }
  olaylar.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const acik = new Map(); // sınıf -> kaç tane açık
  const siniflar = () => [...acik.keys()].join(' ');
  let h = '<div class="sl">';
  let k = 0;
  // Metni [k, son) arası, satır sonlarında div'leri kapatıp açarak yazar
  const yaz = (son) => {
    if (son <= k) return;
    const s = siniflar();
    const parca = metin.slice(k, son).split('\n').map(kac);
    const sar = (t) => (s && t ? `<span class="${s}">${t}</span>` : t);
    h += parca.map(sar).join('</div><div class="sl">');
    k = son;
  };
  for (const [yer, tur, sinif] of olaylar) {
    yaz(yer);
    if (tur === 1) acik.set(sinif, (acik.get(sinif) || 0) + 1);
    else if (acik.get(sinif) > 1) acik.set(sinif, acik.get(sinif) - 1);
    else acik.delete(sinif);
  }
  yaz(metin.length);
  isaret.innerHTML = h + '</div>';
  isaret.scrollTop = kaynak.scrollTop;
}

// ====================================================================
// Geri alma
// Tarayıcının kendi geri alması program yaptığı değişiklikleri (pano, alternatif seçme)
// her zaman kaydetmiyor. Bu yüzden geri almayı kendimiz tutarız: her değişiklik bir adım.
// ====================================================================

const gecmis = { yigin: [], i: -1, sonTur: '', sonZaman: 0 };

function gecmisiSifirla() {
  gecmis.yigin = [{ metin: kaynak.value, secim: [kaynak.selectionStart, kaynak.selectionEnd] }];
  gecmis.i = 0;
  gecmis.sonTur = '';
}

// tur: 'yazma' ve 'silme' art arda gelince tek adım sayılır; boşluk ve diğerleri yeni adım açar
function gecmiseEkle(tur) {
  const simdi = { metin: kaynak.value, secim: [kaynak.selectionStart, kaynak.selectionEnd] };
  const t = Date.now();
  const birlestir = (tur === 'yazma' || tur === 'silme') && tur === gecmis.sonTur && t - gecmis.sonZaman < 1500 && gecmis.i > 0 && gecmis.i === gecmis.yigin.length - 1;
  if (birlestir) gecmis.yigin[gecmis.i] = simdi;
  else {
    gecmis.yigin.length = gecmis.i + 1;
    gecmis.yigin.push(simdi);
    gecmis.i++;
    if (gecmis.yigin.length > 400) { gecmis.yigin.shift(); gecmis.i--; }
  }
  gecmis.sonTur = tur;
  gecmis.sonZaman = t;
}

function gecmisAdim(yon) {
  const j = gecmis.i + yon;
  if (j < 0 || j >= gecmis.yigin.length) return;
  // Geri alırken imleç değişikliğin başladığı yere döner
  const hedef = gecmis.yigin[j];
  const secim = yon < 0 ? gecmis.yigin[gecmis.i].secimOnce || hedef.secim : hedef.secim;
  gecmis.i = j;
  gecmis.sonTur = '';
  const kaydirma = kaynak.scrollTop;
  kaynak.value = hedef.metin;
  kaynak.setSelectionRange(Math.min(secim[0], kaynak.value.length), Math.min(secim[1], kaynak.value.length));
  kaynak.scrollTop = kaydirma;
  metinDegisti();
  imleciGoster();
}

// Program metni değiştirir: geri alınabilir tek adım. secim: sonra seçilecek [baş, son]
function metniDegistir(bas, son, yeni, secim) {
  const kaydirma = kaynak.scrollTop;
  const once = [kaynak.selectionStart, kaynak.selectionEnd];
  kaynak.setRangeText(yeni, bas, son, 'end');
  if (secim) kaynak.setSelectionRange(secim[0], secim[1]);
  gecmiseEkle('diger');
  gecmis.yigin[gecmis.i].secimOnce = once;
  kaynak.scrollTop = kaydirma;
  metinDegisti();
}

// ====================================================================
// Metin her değiştiğinde (yazma, program, geri alma)
// ====================================================================

function metinDegisti() {
  hizliGuncelle();
  katmanlariHizala();
  dosyaAdiniGoster();
  taslakKaydet();
  if (bul.acik && bul.mod !== 'git') bulGecikmeli();
  cizimIste();
}

kaynak.addEventListener('beforeinput', (e) => {
  if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') {
    e.preventDefault();
    gecmisAdim(e.inputType === 'historyUndo' ? -1 : 1);
  }
});

kaynak.addEventListener('input', (e) => {
  const tur = e.inputType === 'insertText' && e.data && !/\s/.test(e.data) ? 'yazma'
    : e.inputType && e.inputType.startsWith('delete') ? 'silme' : 'diger';
  gecmiseEkle(tur);
  metinDegisti();
});

// ====================================================================
// Satırlar ve imleç
// ====================================================================

function satirBaslangici(n) {
  const metin = kaynak.value;
  let yer = 0;
  for (let i = 1; i < n; i++) {
    const j = metin.indexOf('\n', yer);
    if (j === -1) return metin.length;
    yer = j + 1;
  }
  return yer;
}

function mevcutSatir() {
  const i = kaynak.selectionStart;
  const bas = kaynak.value.lastIndexOf('\n', i - 1) + 1;
  let son = kaynak.value.indexOf('\n', i);
  if (son === -1) son = kaynak.value.length;
  return { bas, son, metin: kaynak.value.slice(bas, son) };
}

function yaziyiGoster() {
  if (durum.gorunum === 'kagit') gorunumSec('ikisi');
}

// İmlecin olduğu satır ekranda değilse oraya kaydırır
function imleciGoster() {
  const n = kaynak.value.slice(0, kaynak.selectionStart).split('\n').length;
  const el = vurgu.children[n - 1];
  if (!el) return;
  const ust = el.offsetTop;
  if (ust < kaynak.scrollTop + 20 || ust + el.offsetHeight > kaynak.scrollTop + kaynak.clientHeight - 40) {
    kaynak.scrollTop = ust - kaynak.clientHeight / 3;
    katmanlariHizala();
  }
}

// Bir aralığı seçer ve gösterir
function araligaGit(bas, son = bas, odak = true) {
  yaziyiGoster();
  if (odak) kaynak.focus({ preventScroll: true });
  kaynak.setSelectionRange(bas, son);
  imleciGoster();
  konumuGuncelle();
}

function satiraGit(n) {
  araligaGit(satirBaslangici(n));
}

function konumuGuncelle() {
  imlecSatiriniIsaretle();
  const el = $('konum');
  if (!el) return;
  const once = kaynak.value.slice(0, kaynak.selectionStart);
  const satir = once.split('\n').length;
  const sutun = kaynak.selectionStart - once.lastIndexOf('\n');
  const secili = kaynak.selectionEnd - kaynak.selectionStart;
  let metin = `satır ${satir}, sütun ${sutun}${secili ? ` (${secili} seçili)` : ''}`;
  const tani = durum.uyarilar.find((u) => !u.dosya && u.satir === satir);
  el.innerHTML = kac(metin) + (tani ? `<span class="satir-tani">${kac(tani.mesaj)}</span>` : '');
  el.title = tani ? tani.mesaj : '';
}

['keyup', 'click', 'select', 'focus'].forEach((olay) => kaynak.addEventListener(olay, konumuGuncelle));
document.addEventListener('selectionchange', () => { if (document.activeElement === kaynak) konumuGuncelle(); });

// ====================================================================
// Klavye
// ====================================================================

function sar(isaretMetni) {
  const { selectionStart: a, selectionEnd: b, value } = kaynak;
  const secili = value.slice(a, b);
  const n = isaretMetni.length;
  metniDegistir(a, b, isaretMetni + secili + isaretMetni, secili ? [a, b + 2 * n] : [a + n, a + n]);
}

// Seçili satırları içeri ya da dışarı alır
function girinti(disari) {
  const { selectionStart: a, selectionEnd: b, value } = kaynak;
  const cokSatir = value.slice(a, b).includes('\n');
  if (!cokSatir && !disari) {
    metniDegistir(a, b, '  ', [a + 2, a + 2]);
    return;
  }
  const bas = value.lastIndexOf('\n', a - 1) + 1;
  // Seçim bir satırın en başında bitiyorsa o satıra dokunma
  const sonYer = b > a && value[b - 1] === '\n' ? b - 1 : b;
  let son = value.indexOf('\n', sonYer);
  if (son === -1) son = value.length;
  const satirlar = value.slice(bas, son).split('\n');
  const yeni = satirlar.map((s) => (disari ? s.replace(/^( {1,2}|\t)/, '') : s ? '  ' + s : s)).join('\n');
  if (yeni === satirlar.join('\n')) return;
  if (cokSatir) metniDegistir(bas, son, yeni, [bas, bas + yeni.length]);
  else {
    const fark = son - bas - yeni.length;
    metniDegistir(bas, son, yeni, [Math.max(bas, a - fark), Math.max(bas, a - fark)]);
  }
}

// Enter: listeyi, görevleri ve alıntıyı sürdürür. Boş öğede Enter listeyi bitirir.
function enter() {
  if (kaynak.selectionStart !== kaynak.selectionEnd) return false;
  const s = mevcutSatir();
  if (kaynak.selectionStart !== s.son) return false;
  let m = Murekkep.LISTE_SATIRI.exec(s.metin);
  let devam;
  if (m) devam = m[1] + (m[2] || '[ ]') + ' ';
  else if ((m = Murekkep.ALINTI_SATIRI.exec(s.metin))) devam = m[1] + '| ';
  else return false;
  if (!s.metin.slice(m[0].length).trim()) metniDegistir(s.bas, s.son, '', [s.bas, s.bas]);
  else {
    const yer = s.son + 1 + devam.length;
    metniDegistir(s.son, s.son, '\n' + devam, [yer, yer]);
  }
  imleciGoster();
  return true;
}

kaynak.addEventListener('keydown', (e) => {
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();

  if (ctrl && !e.altKey && (k === 'z' || k === 'y')) {
    e.preventDefault();
    gecmisAdim(k === 'y' || e.shiftKey ? 1 : -1);
    return;
  }
  if (e.key === 'Tab' && !ctrl && !e.altKey) {
    e.preventDefault();
    girinti(e.shiftKey);
    return;
  }
  if (e.key === 'Enter' && !ctrl && !e.shiftKey && !e.altKey) {
    if (enter()) e.preventDefault();
    return;
  }
  if (ctrl && !e.shiftKey && k === 'b') { e.preventDefault(); sar('*'); }
  else if (ctrl && !e.shiftKey && k === 'i') { e.preventDefault(); sar('/'); }
  else if (ctrl && e.key === '.') { e.preventDefault(); imlectekiAlternatif(); }
});

// ====================================================================
// Kaydırma: katmanlar ve kâğıt yazıyla birlikte kayar
// ====================================================================

let kaydirmaBekliyor = false;
kaynak.addEventListener('scroll', () => {
  katmanlariHizala();
  if (kaydirmaBekliyor) return;
  kaydirmaBekliyor = true;
  requestAnimationFrame(() => {
    kaydirmaBekliyor = false;
    kagidiEsle();
  });
});

// Ekranın tepesindeki satır, kesirli: 12.4 -> 12. satırın %40'ı geçilmiş
function ustSatir() {
  const satirlar = vurgu.children;
  if (!satirlar.length) return 1;
  const hedef = kaynak.scrollTop + 28;
  let lo = 0;
  let hi = satirlar.length - 1;
  while (lo < hi) {
    const orta = (lo + hi + 1) >> 1;
    if (satirlar[orta].offsetTop <= hedef) lo = orta;
    else hi = orta - 1;
  }
  const el = satirlar[lo];
  const kesir = el.offsetHeight ? Math.min(1, Math.max(0, (hedef - el.offsetTop) / el.offsetHeight)) : 0;
  return lo + 1 + kesir;
}

// ====================================================================
// Bul, değiştir, satıra git
// ====================================================================

const bul = { acik: false, mod: 'bul', eslesmeler: [], secili: -1 };
const bulCubugu = $('bulCubugu');
const bulGirdi = $('bulGirdi');
const degistirGirdi = $('degistirGirdi');

function bulAc(mod) {
  bul.acik = true;
  bul.mod = mod;
  yaziyiGoster();
  bulCubugu.hidden = false;
  bulCubugu.dataset.mod = mod;
  $('degistirSatiri').hidden = mod !== 'degistir';
  $('bulSecenekler').hidden = mod === 'git';
  bulGirdi.placeholder = mod === 'git' ? 'Satır numarası' : 'Bul';
  if (mod === 'git') bulGirdi.value = '';
  else {
    const secili = kaynak.value.slice(kaynak.selectionStart, kaynak.selectionEnd);
    if (secili && !secili.includes('\n')) bulGirdi.value = secili;
  }
  bulGirdi.focus();
  bulGirdi.select();
  bulGuncelle(true);
}

function bulKapat() {
  bul.acik = false;
  bulCubugu.hidden = true;
  bul.eslesmeler = [];
  isaretleriCiz();
  kaynak.focus();
}

function bulKalibi() {
  const sorgu = bulGirdi.value;
  if (!sorgu) return null;
  const kacmis = sorgu.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(kacmis, 'g' + ($('bulHarf').getAttribute('aria-pressed') === 'true' ? '' : 'i') + 'u');
}

// Eşleşmeleri yeniden bulur. ilk: imleçten sonraki ilk eşleşmeyi seç
function bulGuncelle(ilk) {
  if (bul.mod === 'git') {
    $('bulSayac').textContent = `/ ${satirMetinleri.length}`;
    return;
  }
  const kalip = bulKalibi();
  bul.eslesmeler = [];
  if (kalip) {
    let m;
    while ((m = kalip.exec(kaynak.value)) && bul.eslesmeler.length < 10000) {
      if (!m[0].length) { kalip.lastIndex++; continue; }
      bul.eslesmeler.push([m.index, m.index + m[0].length]);
    }
  }
  if (ilk || bul.secili >= bul.eslesmeler.length) {
    const imlec = kaynak.selectionStart;
    bul.secili = bul.eslesmeler.findIndex(([a]) => a >= imlec);
    if (bul.secili === -1) bul.secili = bul.eslesmeler.length ? 0 : -1;
  }
  $('bulSayac').textContent = bul.eslesmeler.length ? `${bul.secili + 1}/${bul.eslesmeler.length}` : bulGirdi.value ? 'yok' : '';
  isaretleriCiz();
}

let bulZamanlayici = null;
function bulGecikmeli() {
  clearTimeout(bulZamanlayici);
  bulZamanlayici = setTimeout(() => bulGuncelle(false), 150);
}

function bulGit(yon) {
  if (!bul.eslesmeler.length) return;
  bul.secili = (bul.secili + yon + bul.eslesmeler.length) % bul.eslesmeler.length;
  const [a, b] = bul.eslesmeler[bul.secili];
  araligaGit(a, b, false);
  bulGuncelle(false);
}

function birDegistir() {
  const e = bul.eslesmeler[bul.secili];
  if (!e) return;
  const yeni = degistirGirdi.value;
  metniDegistir(e[0], e[1], yeni, [e[0], e[0] + yeni.length]);
  bulGuncelle(false);
  bul.secili = bul.eslesmeler.findIndex(([a]) => a >= e[0] + yeni.length);
  if (bul.secili === -1) bul.secili = bul.eslesmeler.length ? 0 : -1;
  if (bul.secili !== -1) bulGit(0);
}

function hepsiniDegistir() {
  if (!bul.eslesmeler.length) return;
  const yeni = degistirGirdi.value;
  const bas = bul.eslesmeler[0][0];
  const son = bul.eslesmeler[bul.eslesmeler.length - 1][1];
  let metin = '';
  let k = bas;
  for (const [a, b] of bul.eslesmeler) { metin += kaynak.value.slice(k, a) + yeni; k = b; }
  const n = bul.eslesmeler.length;
  metniDegistir(bas, son, metin, [bas, bas]);
  bulGuncelle(true);
  bildir(`${n} yer değiştirildi`);
}

bulGirdi.addEventListener('input', () => bulGuncelle(true));
bulGirdi.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    if (bul.mod === 'git') {
      const n = parseInt(bulGirdi.value, 10);
      if (n > 0) { bulKapat(); satiraGit(Math.min(n, satirMetinleri.length)); }
    } else bulGit(e.shiftKey ? -1 : 1);
  } else if (e.key === 'Escape') { e.preventDefault(); bulKapat(); }
});
degistirGirdi.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); if (e.ctrlKey || e.metaKey) hepsiniDegistir(); else birDegistir(); }
  else if (e.key === 'Escape') { e.preventDefault(); bulKapat(); }
});
$('bulOnceki').addEventListener('click', () => bulGit(-1));
$('bulSonraki').addEventListener('click', () => bulGit(1));
$('bulKapat').addEventListener('click', bulKapat);
$('birDegistir').addEventListener('click', birDegistir);
$('hepsiniDegistir').addEventListener('click', hepsiniDegistir);
$('bulHarf').addEventListener('click', (e) => {
  const b = e.currentTarget;
  b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
  bulGuncelle(true);
  bulGirdi.focus();
});
