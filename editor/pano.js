// Pano: bölümler kart olarak. Sürükleyince (ya da Alt+ok) bölümler kaynakta da yer değiştirir.
// Karttaki durum rozetine tıklayınca durum değişir, özete tıklayınca özet yazılır.

'use strict';

// Bölümler: en üst seviyedeki başlıklar. Tek bir ana başlık varsa bir alt seviyeye inilir.
// Kelime sayıları ve açık işler çekirdeğin istatistiğinden gelir (dahil edilen dosyalar dahil).
function bolumleriBul() {
  const tum = (durum.istatistik ? durum.istatistik.bolumler : []).filter((b) => !b.dosya);
  if (!tum.length) return { seviye: 0, bolumler: [] };
  let seviye = Math.min(...tum.map((b) => b.seviye));
  if (tum.filter((b) => b.seviye === seviye).length === 1 && tum.some((b) => b.seviye === seviye + 1)) seviye++;

  const satirSayisi = satirMetinleri.length;
  const ilgili = tum.filter((b) => b.seviye <= seviye);
  const bolumler = [];
  ilgili.forEach((b, i) => {
    if (b.seviye !== seviye) return;
    const sonraki = ilgili[i + 1];
    // Bölümün kelimeleri: kendisi ve altındaki daha küçük başlıklar
    const k = tum.indexOf(b);
    let kelime = 0;
    let acik = 0;
    let notlar = 0;
    for (let j = k; j < tum.length && (j === k || tum[j].seviye > seviye); j++) {
      kelime += tum[j].kelime;
      acik += tum[j].acik;
      notlar += tum[j].notlar;
    }
    bolumler.push({ ...b, kelime, acik, notlar, bas: b.satir, son: sonraki ? sonraki.satir - 1 : satirSayisi });
  });
  return { seviye, bolumler };
}

function panoyuCiz() {
  const { bolumler } = bolumleriBul();
  if (!bolumler.length) {
    pano.innerHTML = '<p class="oynat-bos">Pano, belgedeki bölümleri kart olarak gösterir. Bölüm açmak için başlık yaz: <code>== Bölüm adı</code></p>';
    return;
  }
  const odak = document.activeElement && document.activeElement.closest('.kart');
  const odakNo = odak ? odak.dataset.i : null;
  const kartlar = bolumler.map((b, i) => {
    const rozet = `<button class="rozet rozet-${rozetSinifi(b.durum)}" data-durum="${i}" title="Durumu değiştir">${kac(b.durum || 'durum yok')}</button>`;
    const ozet = b.ozet
      ? `<div class="kart-ozet" data-ozet="${i}" title="Özeti değiştir">${kac(b.ozet)}</div>`
      : `<div class="kart-ozet bos" data-ozet="${i}">+ özet yaz</div>`;
    return `<article class="kart" draggable="true" tabindex="0" data-i="${i}" data-satir="${b.bas}">
      <div class="kart-ust"><span class="kart-no">${i + 1}</span>${rozet}</div>
      <h3>${kac(b.metin)}</h3>
      ${ozet}
      <div class="kart-alt"><span>${b.kelime} kelime</span>${b.acik ? `<span class="uyari">${b.acik} açık iş</span>` : ''}${b.notlar ? `<span>${b.notlar} not</span>` : ''}</div>
    </article>`;
  });
  pano.innerHTML =
    `<p class="pano-ipucu">Kartları sürükle ya da seçip Alt+←/→ ile taşı. Tıklayınca ya da Enter'a basınca bölüme gider.</p>` +
    `<div class="pano">${kartlar.join('')}</div>`;
  if (odakNo !== null) {
    const k = pano.querySelector(`.kart[data-i="${odakNo}"]`);
    if (k) k.focus();
  }
}

// --------------------------------------------------------------------
// Taşıma
// --------------------------------------------------------------------

// Bölüm metinlerini yeni sıraya göre dizer; tek adımda geri alınabilir.
// Her bölüm kendi boş satırlarını taşır; araya en az bir boş satır kalır.
function bolumleriTasi(eski, yeni) {
  guncelBelge();
  const { bolumler } = bolumleriBul();
  if (eski === yeni || eski + 1 === yeni || !bolumler[eski]) return;
  const satirlar = kaynak.value.split('\n');
  const parcalar = bolumler.map((b) => {
    const p = satirlar.slice(b.bas - 1, b.son);
    let bosluk = 0;
    while (p.length && p[p.length - 1].trim() === '') { p.pop(); bosluk++; }
    return { satirlar: p, bosluk };
  });
  const sonBosluk = parcalar[parcalar.length - 1].bosluk;
  const [tasinan] = parcalar.splice(eski, 1);
  const yer = yeni > eski ? yeni - 1 : yeni;
  parcalar.splice(yer, 0, tasinan);
  // Satır dizisi olarak birleştir: sırası değişmeyen bir belge birebir aynı kalır
  const bosluk = (p, i) => (i === parcalar.length - 1 ? sonBosluk : Math.max(1, p.bosluk));
  const yeniSatirlar = parcalar.flatMap((p, i) => [...p.satirlar, ...Array(bosluk(p, i)).fill('')]);
  const bas = satirBaslangici(bolumler[0].bas);
  const sonL = bolumler[bolumler.length - 1].son;
  const son = sonL >= satirlar.length ? kaynak.value.length : satirBaslangici(sonL + 1) - 1;
  // Taşınan bölümün başlığı seçili kalsın
  const onceki = parcalar.slice(0, yer).reduce((t, p, i) => t + p.satirlar.length + bosluk(p, i), 0);
  metniDegistir(bas, son, yeniSatirlar.join('\n'));
  const baslik = satirBaslangici(bolumler[0].bas + onceki);
  kaynak.setSelectionRange(baslik, baslik);
  ciz();
  bildir('Bölüm taşındı · Ctrl+Z geri alır');
  const k = pano.querySelector(`.kart[data-i="${yer}"]`);
  if (k) k.focus();
}

let suruklenen = null;
pano.addEventListener('dragstart', (e) => {
  const kart = e.target.closest('.kart');
  if (!kart) return;
  suruklenen = Number(kart.dataset.i);
  kart.classList.add('surukleniyor');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', String(suruklenen));
});
pano.addEventListener('dragover', (e) => {
  const kart = e.target.closest('.kart');
  if (!kart || suruklenen === null) return;
  e.preventDefault();
  e.stopPropagation();
  pano.querySelectorAll('.hedef-once, .hedef-sonra').forEach((k) => k.classList.remove('hedef-once', 'hedef-sonra'));
  const r = kart.getBoundingClientRect();
  kart.classList.add(e.clientX < r.left + r.width / 2 ? 'hedef-once' : 'hedef-sonra');
});
pano.addEventListener('dragend', () => {
  suruklenen = null;
  pano.querySelectorAll('.kart').forEach((k) => k.classList.remove('surukleniyor', 'hedef-once', 'hedef-sonra'));
});
pano.addEventListener('drop', (e) => {
  const kart = e.target.closest('.kart');
  if (!kart || suruklenen === null) return;
  e.preventDefault();
  e.stopPropagation();
  const hedef = Number(kart.dataset.i) + (kart.classList.contains('hedef-sonra') ? 1 : 0);
  const kaynakNo = suruklenen;
  suruklenen = null;
  bolumleriTasi(kaynakNo, hedef);
});

pano.addEventListener('click', (e) => {
  const durumDugmesi = e.target.closest('[data-durum]');
  if (durumDugmesi) { durumuDegistir(Number(durumDugmesi.dataset.durum)); return; }
  const ozet = e.target.closest('[data-ozet]');
  if (ozet) { ozetiYaz(Number(ozet.dataset.ozet), ozet); return; }
  if (e.target.closest('textarea')) return;
  const kart = e.target.closest('.kart');
  if (kart) satiraGit(Number(kart.dataset.satir));
});

pano.addEventListener('keydown', (e) => {
  const kart = e.target.closest('.kart');
  if (!kart || e.target !== kart) return;
  const i = Number(kart.dataset.i);
  if (e.key === 'Enter') { e.preventDefault(); satiraGit(Number(kart.dataset.satir)); }
  else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowUp')) { e.preventDefault(); bolumleriTasi(i, i - 1); }
  else if (e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowDown')) { e.preventDefault(); bolumleriTasi(i, i + 2); }
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    const k = pano.querySelector(`.kart[data-i="${i + (e.key === 'ArrowLeft' ? -1 : 1)}"]`);
    if (k) k.focus();
  }
});

// --------------------------------------------------------------------
// Durum ve özet
// --------------------------------------------------------------------

const DURUMLAR = [null, 'taslak', 'gözden geçir', 'bitti'];

// Başlık satırındaki [durum]'u bir sonrakine çevirir
function durumuDegistir(i) {
  guncelBelge();
  const b = bolumleriBul().bolumler[i];
  if (!b) return;
  const bas = satirBaslangici(b.bas);
  let son = kaynak.value.indexOf('\n', bas);
  if (son === -1) son = kaynak.value.length;
  const satir = kaynak.value.slice(bas, son);
  // Yorum varsa durum yorumdan önce durur
  const yorum = satir.search(/\s;;/);
  const govde = yorum === -1 ? satir : satir.slice(0, yorum);
  const kuyruk = yorum === -1 ? '' : satir.slice(yorum);
  const yalin = govde.replace(/\s*\[(taslak|gözden geçir|bitti)\]\s*$/u, '').replace(/\s+$/, '');
  const yeniDurum = DURUMLAR[(DURUMLAR.indexOf(b.durum || null) + 1) % DURUMLAR.length];
  const yeni = yalin + (yeniDurum ? ` [${yeniDurum}]` : '') + kuyruk;
  metniDegistir(bas, son, yeni);
  ciz();
}

// Kartın üstünde küçük bir yazı kutusu açar; Enter ya da odaktan çıkınca özet kaynağa yazılır
function ozetiYaz(i, el) {
  guncelBelge();
  const b = bolumleriBul().bolumler[i];
  if (!b) return;
  const kutu = document.createElement('textarea');
  kutu.className = 'kart-ozet-yaz';
  kutu.value = b.ozet || '';
  kutu.placeholder = 'Bölümün kısa özeti';
  el.replaceWith(kutu);
  kutu.focus();
  let bitti = false;
  const bitir = (kaydet) => {
    if (bitti) return;
    bitti = true;
    if (kaydet && kutu.value.trim() !== (b.ozet || '')) ozetiKaynagaYaz(b, kutu.value.trim());
    else panoyuCiz();
  };
  kutu.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); bitir(true); }
    else if (e.key === 'Escape') { e.preventDefault(); bitir(false); }
  });
  kutu.addEventListener('blur', () => bitir(true));
}

function ozetiKaynagaYaz(b, metin) {
  const baslik = durum.belge.cocuklar.find((d) => d.tur === 'baslik' && d.satir === b.satir);
  if (!baslik) return;
  const blok = metin ? `::özet\n${metin}\n::` : '';
  if (baslik.ozetAra) {
    // Var olan özet bloğunu değiştir (silinecekse arkasındaki satır sonuyla birlikte)
    let [bas, son] = baslik.ozetAra;
    if (!metin && kaynak.value[son] === '\n') son++;
    metniDegistir(bas, son, blok);
  } else if (metin) {
    // Başlık satırının hemen altına ekle
    const satirSonu = baslik.ara[1];
    metniDegistir(satirSonu, satirSonu, '\n' + blok);
  }
  ciz();
}
