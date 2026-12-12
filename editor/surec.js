// Süreç paneli ve durum çubuğu.
//
// Süreç paneli belgedeki bütün açık işleri listeler: uyarılar, sorular, boşluklar, notlar,
// alternatifler, çekmece, çizikler, bölümler. Tıklayınca kaynakta tam o yer seçilir.
// Soru, not ve çizik panelden kaldırılabilir (× düğmesi; Ctrl+Z geri getirir).

'use strict';

function duzYazi(dugumler) {
  let s = '';
  Murekkep.gez(dugumler, (d) => { if (d.tur === 'metin' || d.tur === 'kod') s += d.deger; });
  return s.trim();
}

function sureciCiz() {
  const belge = durum.belge;
  if (!belge) return;
  const satirMetni = (n, dosya) => {
    if (dosya) {
      const d = durum.klasor && durum.klasor.dosyalar.get(dosya);
      return d ? (d.metin.split('\n')[n - 1] || '').trim() : '';
    }
    return (satirMetinleri[n - 1] || '').trim();
  };
  const gruplar = { soru: [], bosluk: [], not: [], alternatif: [], cizik: [], cekmece: [] };

  Murekkep.gez(belge.cocuklar, (d, dosya) => {
    const oge = (yazi, silinir) => ({ satir: d.satir, ara: d.ara, dosya, yazi, silinir, altNo: d.altNo });
    if (d.tur === 'kenar') gruplar[d.cesit === 'soru' ? 'soru' : 'not'].push(oge(duzYazi(d.icerik), true));
    else if (d.tur === 'bosluk') gruplar.bosluk.push(oge(d.ipucu ? `${d.ipucu}: ${satirMetni(d.satir, dosya)}` : satirMetni(d.satir, dosya)));
    else if (d.tur === 'alternatif') gruplar.alternatif.push(oge(d.hamSecenekler.join(' | ')));
    else if (d.tur === 'cizik') gruplar.cizik.push(oge(duzYazi(d.icerik), true));
    else if (d.tur === 'blok' && d.ad === 'çekmece') gruplar.cekmece.push(oge(duzYazi(d.cocuklar).slice(0, 90)));
  });

  let sayac = 0;
  const ogeler = new Map(); // düğme no -> öğe
  const dugme = (o, ic) => {
    const no = sayac++;
    ogeler.set(no, o);
    const gidilebilir = !o.dosya || (durum.klasor && durum.klasor.dosyalar.has(o.dosya));
    const dosya = o.dosya ? `<span class="dosya">${kac(o.dosya)}</span>` : '';
    const sil = o.silinir && !o.dosya ? `<button class="eylem" data-sil="${no}" title="Kaldır (Ctrl+Z geri getirir)">×</button>` : '';
    return `<li><button data-git="${no}"${gidilebilir ? '' : ' disabled'}><span class="no">${o.satir || ''}</span><span>${dosya}${ic}</span></button>${sil}</li>`;
  };
  const liste = (dizi) =>
    dizi.length ? `<ul>${dizi.map((o) => dugme(o, kac(o.yazi || '…'))).join('')}</ul>` : '<div class="bos">yok</div>';
  const grup = (baslik, dizi, sinif = '') =>
    `<h2 class="${sinif}"><span>${baslik}</span><span>${dizi.length}</span></h2>${liste(dizi)}`;

  const uyarilar = durum.uyarilar.map((u) => ({ ...u, yazi: u.mesaj }));
  const uyariHTML = uyarilar.length
    ? `<h2 class="uyari-baslik"><span>Uyarılar</span><span>${uyarilar.length}</span></h2><ul>${uyarilar
        .map((u) => dugme(u, `<span class="${u.derece === 'bilgi' ? 'derece-bilgi' : ''}">${kac(u.yazi)}</span>`))
        .join('')}</ul>`
    : '';

  const bolumler = (durum.istatistik ? durum.istatistik.bolumler : []).filter((b) => !b.dosya);
  const bolumHTML = bolumler.length
    ? `<ul>${bolumler
        .map((b) => {
          const rozet = b.durum ? `<span class="rozet rozet-${rozetSinifi(b.durum)}">${kac(b.durum)}</span>` : '';
          const girinti = '&nbsp;'.repeat((b.seviye - 1) * 3);
          return dugme({ satir: b.satir }, `${girinti}${kac(b.metin)}${rozet}`);
        })
        .join('')}</ul>`
    : '<div class="bos">yok</div>';

  surecOgeleri = ogeler;
  surecPaneli.innerHTML =
    uyariHTML +
    grup('Açık sorular', gruplar.soru) +
    grup('Boşluklar', gruplar.bosluk) +
    grup('Kenar notları', gruplar.not) +
    grup('Alternatifler', gruplar.alternatif) +
    grup('Çekmece', gruplar.cekmece) +
    grup('Çizikler', gruplar.cizik) +
    `<h2><span>Bölümler</span><span>${bolumler.length}</span></h2>${bolumHTML}`;
}

let surecOgeleri = new Map();

surecPaneli.addEventListener('click', async (e) => {
  const sil = e.target.closest('[data-sil]');
  if (sil) {
    const o = surecOgeleri.get(Number(sil.dataset.sil));
    if (o && o.ara) {
      // Önündeki boşluklarla birlikte kaldır (not satır sonundaysa satır temiz kalsın)
      let [bas, son] = o.ara;
      while (bas > 0 && (kaynak.value[bas - 1] === ' ' || kaynak.value[bas - 1] === '\t')) bas--;
      metniDegistir(bas, son, '', [bas, bas]);
      bildir('Kaldırıldı · Ctrl+Z geri getirir');
    }
    return;
  }
  const b = e.target.closest('[data-git]');
  if (!b) return;
  const o = surecOgeleri.get(Number(b.dataset.git));
  if (!o) return;
  if (o.dosya && o.dosya !== durum.yol) {
    if (!(await klasordenAc(o.dosya))) return;
    satiraGit(o.satir);
    return;
  }
  if (o.ara) araligaGit(o.ara[0], o.ara[1]);
  else satiraGit(o.satir);
  if (o.altNo) {
    const el = vurgu.children[o.satir - 1];
    if (el) alternatifMenusu(el.getBoundingClientRect(), o.altNo);
  }
});

// ====================================================================
// Durum çubuğu: kelime, hedef, son tarih, bugün yazılan, sayaçlar, konum
// ====================================================================

// Bugün yazılan: her belge için günün ilk kelime sayısı saklanır, şimdiki sayıdan çıkarılır
function bugununTarihi() {
  const t = new Date();
  return `${t.getFullYear()}-${t.getMonth() + 1}-${t.getDate()}`;
}

let gunluk = null; // { gun, bas }
function gunlukBaslat() {
  gunluk = null;
}

function bugunYazilan(kelime) {
  const anahtar = 'gunluk:' + belgeKimligi();
  const gun = bugununTarihi();
  if (!gunluk || gunluk.gun !== gun) {
    try { gunluk = JSON.parse(depo.oku(anahtar) || 'null'); } catch (e) { gunluk = null; }
    if (!gunluk || gunluk.gun !== gun) {
      gunluk = { gun, bas: kelime };
      depo.yaz(anahtar, JSON.stringify(gunluk));
    }
  }
  return kelime - gunluk.bas;
}

function durumCubugunuCiz() {
  const ist = durum.istatistik;
  if (!ist) return;
  const parcalar = [];
  if (ist.hedef) {
    const yuzde = Math.min(100, Math.round((ist.kelime / ist.hedef) * 100));
    parcalar.push(
      `<span class="hedef"><b>${ist.kelime}</b> / ${ist.hedef} kelime` +
      `<span class="hedef-cubuk"><span style="width:${yuzde}%"></span></span>%${yuzde}</span>`
    );
  } else {
    parcalar.push(`<span class="hedef"><b>${ist.kelime}</b> kelime</span>`);
  }
  const bugun = bugunYazilan(ist.kelime);
  const gerekli = ist.gunluk ? ` / ~${ist.gunluk}` : '';
  parcalar.push(`<span class="sayac bugun" title="Bugün yazılan${ist.gunluk ? ' / hedefe yetişmek için günde gereken' : ''}">bugün <b>${bugun >= 0 ? '+' : ''}${bugun}</b>${gerekli}</span>`);
  if (ist.son) {
    if (ist.kalanGun === null) parcalar.push(`<span class="sayac">son: ${kac(ist.son)}</span>`);
    else if (ist.kalanGun <= 0) parcalar.push('<span class="sayac sayac-soru"><b>son tarih geçti</b></span>');
    else parcalar.push(`<span class="sayac"><b>${ist.kalanGun}</b> gün kaldı</span>`);
  }
  const sayac = (n, ad, sinif = '') =>
    `<button class="sayac ${sinif}" data-surec title="Süreç panelini aç"><b>${n}</b> ${ad}</button>`;
  parcalar.push(sayac(ist.sorular, 'soru', ist.sorular ? 'sayac-soru' : ''));
  parcalar.push(sayac(ist.bosluklar, 'boşluk', ist.bosluklar ? 'sayac-soru' : ''));
  parcalar.push(sayac(ist.notlar, 'not'));
  parcalar.push(sayac(ist.alternatifler, 'alternatif'));
  const uyari = durum.uyarilar.filter((u) => u.derece !== 'bilgi').length;
  if (uyari) parcalar.push(sayac(uyari, 'uyarı', 'sayac-soru'));
  parcalar.push(`<span class="konum" id="konum"></span>`);
  $('durum').innerHTML = parcalar.join('');
  konumuGuncelle();
}

$('durum').addEventListener('click', (e) => {
  if (e.target.closest('[data-surec]')) surecAc(true);
});
