// Mürekkep testleri. Çalıştırmak için: node test.js
// Her test bir Mürekkep parçasını ayrıştırıp sonucu kontrol eder.
// Kurallardan biri bozulursa hangi testin kırıldığını söyler.
// Ayrıca SPEC.mrk ve örnek hikâye uyarısız ayrışmalı; spec aynı zamanda test belgesidir.

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const M = require('./murekkep.js');

let gecen = 0;
let kalan = 0;

function test(ad, fn) {
  try {
    fn();
    gecen++;
  } catch (hata) {
    kalan++;
    console.log(`✗ ${ad}\n  ${hata.message.split('\n').join('\n  ')}`);
  }
}

// Konum alanlarını (satır numaraları vb.) atarak sade ağacı verir
const sade = (metin) => JSON.parse(M.json(M.ayristir(metin)));
// Tek satırı ayrıştırıp ilk paragrafın ilk satırını döndürür
const satir = (metin) => sade(metin).cocuklar[0].satirlar[0];
const temiz = (metin) => M.html(M.ayristir(metin));
const calisma = (metin) => M.html(M.ayristir(metin), { mod: 'calisma' });
const turler = (dugumler) => dugumler.map((d) => d.tur);
const kodlar = (metin) => M.kontrol(M.ayristir(metin)).map((u) => u.kod);
const dosyaOku = (yol) => { try { return fs.readFileSync(yol, 'utf8'); } catch (e) { return null; } };

// --- Satır içi ---

test('kalın, italik, altı çizili, vurgu', () => {
  assert.deepStrictEqual(turler(satir('*a* /b/ _c_ !!d!!')), ['kalin', 'metin', 'italik', 'metin', 'alti', 'metin', 'vurgu']);
});

test('a/b italik olmaz', () => {
  assert.deepStrictEqual(turler(satir('ve/veya ile a/b/c')), ['metin']);
});

test('adres italik olmaz ve bağlantı olur', () => {
  const d = satir('bak https://ornek.com/a/b. tamam');
  assert.deepStrictEqual(turler(d), ['metin', 'baglanti', 'metin']);
  assert.strictEqual(d[1].hedef, 'https://ornek.com/a/b');
});

test('adresin sonundaki parantez: açılmışsa kalır, açılmamışsa atılır', () => {
  assert.strictEqual(satir('bak https://tr.wikipedia.org/wiki/Foo_(bar) tamam')[1].hedef, 'https://tr.wikipedia.org/wiki/Foo_(bar)');
  assert.strictEqual(satir('bak (https://ornek.com/a) tamam')[1].hedef, 'https://ornek.com/a');
});

test('italiğin içindeki adres italiği kapatmaz', () => {
  const d = satir('/bak https://ornek.com/ şuna/');
  assert.deepStrictEqual(turler(d), ['italik']);
});

test('snake_case altı çizili olmaz', () => {
  assert.deepStrictEqual(turler(satir('degisken_adi_bu')), ['metin']);
});

test('kaçış karakteri', () => {
  assert.deepStrictEqual(satir('\\*kalın değil\\*'), [{ tur: 'metin', deger: '*kalın değil*' }]);
});

test('iç içe vurgu', () => {
  const d = satir('*kalın /ve italik/*');
  assert.strictEqual(d[0].tur, 'kalin');
  assert.strictEqual(d[0].icerik[1].tur, 'italik');
});

test('kod içinde işaret işlenmez', () => {
  assert.deepStrictEqual(satir('`*a*`'), [{ tur: 'kod', deger: '*a*' }]);
  assert.deepStrictEqual(satir('`` `kod` ``'), [{ tur: 'kod', deger: '`kod`' }]);
});

test('bağlantılar ve görsel', () => {
  const d = satir('[[not]] [[yazı | https://ornek.com]] ![[r.png | harita]]');
  assert.deepStrictEqual(d[0], { tur: 'baglanti', hedef: 'not', yazi: 'not', dis: false });
  assert.deepStrictEqual(d[2], { tur: 'baglanti', hedef: 'https://ornek.com', yazi: 'yazı', dis: true });
  assert.deepStrictEqual(d[4], { tur: 'gorsel', kaynak: 'r.png', aciklama: 'harita' });
});

test('tehlikeli adresler HTML\'e geçmez', () => {
  assert.ok(!temiz('[[x | javascript:alert(1)]]').includes('href="javascript:'));
  assert.ok(!temiz('![[javascript:alert(1)]]').includes('src="javascript:'));
  assert.ok(temiz('[[x | mailto:a@b.com]]').includes('href="mailto:a@b.com"'));
});

test('görsel yolu çözülebilir', () => {
  const h = M.html(M.ayristir('![[harita.png]]'), { gorsel: (k) => 'klasor/' + k });
  assert.ok(h.includes('src="klasor/harita.png"'));
});

test('etiket ve kişi, e-posta değil', () => {
  assert.deepStrictEqual(turler(satir('#lore @Ece')), ['etiket', 'metin', 'kisi']);
  assert.deepStrictEqual(turler(satir('a@b.com ve renk#3')), ['metin']);
});

test('değişken', () => {
  assert.strictEqual(temiz('::meta\nad: Ece\n::\nSelam {$ad}, {$yok}'), '<article class="mrk mrk-temiz">\n<p>Selam Ece, <span class="mrk-eksik" title="tanımlı değil">{$yok}</span></p>\n</article>');
});

test('dipnot', () => {
  const d = satir('Bir^[ilk] iki^[ikinci *kalın*]');
  assert.deepStrictEqual(turler(d), ['metin', 'dipnot', 'metin', 'dipnot']);
  assert.strictEqual(d[3].icerik[1].tur, 'kalin');
  const h = temiz('Bir^[ilk] iki^[ikinci]');
  assert.ok(h.includes('<li id="mrk-dn-2">ikinci'));
});

test('gizli yerlerdeki dipnotlar temiz okumada çıkmaz', () => {
  const metin = 'Görünür.^[bir]\n\n::çekmece\nGizli.^[iki]\n::\n~~eski^[üç]~~ {a | b^[dört]} >> not^[beş]\nSon.^[altı]';
  const h = temiz(metin);
  for (const gizli of ['iki', 'üç', 'dört', 'beş']) assert.ok(!h.includes(gizli), gizli);
  assert.ok(h.includes('<li id="mrk-dn-2">altı'));
  assert.ok(calisma(metin).includes('beş'));
  assert.strictEqual(M.istatistik(M.ayristir(metin)).kelime, 5); // Görünür bir Son altı + "a"
});

test('satır içi yorum', () => {
  assert.deepStrictEqual(satir('görünür ;; görünmez'), [{ tur: 'metin', deger: 'görünür' }]);
});

test('renkler: sadece bilinen adlar', () => {
  const d = satir('{kırmızı: *dikkat*} {yesil: ot}');
  assert.deepStrictEqual([d[0].tur, d[0].renk, d[0].icerik[0].tur], ['renk', 'kırmızı', 'kalin']);
  assert.strictEqual(d[2].renk, 'yeşil');
  assert.deepStrictEqual(turler(satir('{Ece: merhaba}')), ['metin']);
  assert.deepStrictEqual(kodlar('{Ece: merhaba}'), ['renk-bilinmiyor']);
});

test('anlam notu', () => {
  assert.deepStrictEqual(satir('{ardh = toprak}')[0], { tur: 'anlam', icerik: [{ tur: 'metin', deger: 'ardh' }], anlam: 'toprak' });
  assert.ok(temiz('{ardh = toprak}').includes('<ruby class="mrk-anlam">ardh<rp> (</rp><rt>toprak</rt>'));
});

test('süslü parantez öncelikleri', () => {
  assert.strictEqual(satir('{a = b | c}')[0].tur, 'alternatif'); // | önce gelir
  assert.deepStrictEqual(turler(satir('{böyle}')), ['metin']);
  assert.deepStrictEqual(turler(satir('{a = b = c}')), ['metin']);
  assert.strictEqual(satir('{a {$x} | b}')[0].tur, 'alternatif');
});

test('satır içi matematik', () => {
  assert.deepStrictEqual(satir('formül: $x^2 + 1$.')[1], { tur: 'matematik', tex: 'x^2 + 1' });
  assert.deepStrictEqual(turler(satir('fiyat 50$ ve 30$')), ['metin']);
  assert.deepStrictEqual(turler(satir('$5 ile $6 arası')), ['metin']);
});

// --- Yazma süreci ---

test('alternatifler: temizde ilki, çalışmada hepsi', () => {
  const d = satir('Liman {sessizdi | ölü gibiydi}.');
  assert.strictEqual(d[1].tur, 'alternatif');
  assert.strictEqual(d[1].secenekler.length, 2);
  assert.ok(temiz('Liman {sessizdi | ölü gibiydi}.').includes('Liman sessizdi.'));
  assert.ok(calisma('Liman {sessizdi | ölü gibiydi}.').includes('ölü gibiydi'));
});

test('boş alternatif uyarısı', () => {
  assert.deepStrictEqual(kodlar('{a | }'), ['alternatif-bos']);
});

test('tek seçenekli süslü parantez alternatif değil', () => {
  assert.deepStrictEqual(turler(satir('{sadece bu}')), ['metin']);
});

test('kenar notu ve soru temizde gizli', () => {
  const d = satir('Ece kapıyı açtı.  >> hızlı oldu');
  assert.deepStrictEqual(d[1], { tur: 'kenar', cesit: 'not', icerik: [{ tur: 'metin', deger: 'hızlı oldu' }] });
  assert.strictEqual(satir('Gerekli mi? >? emin değilim')[1].cesit, 'soru');
  assert.ok(!temiz('a >> not').includes('not'));
});

test('boşluk ve ipucu', () => {
  assert.deepStrictEqual(satir('Gemi ?? saatte')[1], { tur: 'bosluk', ipucu: null });
  assert.deepStrictEqual(satir('Gemi ??saat kalktı')[1], { tur: 'bosluk', ipucu: 'saat' });
});

test('çizik temizde yok, çalışmada var', () => {
  assert.ok(!temiz('~~eski~~ yeni').includes('eski'));
  assert.ok(calisma('~~eski~~ yeni').includes('<del class="mrk-cizik">eski</del>'));
});

test('bölüm durumu, arkasında yorum olsa da', () => {
  const b = M.ayristir('== Liman [gözden geçir]').cocuklar[0];
  assert.strictEqual(b.durum, 'gözden geçir');
  assert.strictEqual(b.icerik[0].deger, 'Liman');
  const c = M.ayristir('= Başlık [taslak] ;; not').cocuklar[0];
  assert.deepStrictEqual([c.durum, c.icerik[0].deger], ['taslak', 'Başlık']);
});

test('özet başlığa bağlanır', () => {
  const b = M.ayristir('= Bir\n\n::özet\nKısaca.\n::\nMetin.');
  assert.deepStrictEqual(turler(b.cocuklar), ['baslik', 'paragraf']);
  assert.strictEqual(b.cocuklar[0].ozet[0].tur, 'paragraf');
  assert.ok(!temiz('= Bir\n::özet\nKısaca.\n::').includes('Kısaca'));
  assert.ok(calisma('= Bir\n::özet\nKısaca.\n::').includes('<div class="mrk-ozet">'));
  assert.strictEqual(M.istatistik(b).bolumler[0].ozet, 'Kısaca.');
  assert.deepStrictEqual(kodlar('Metin.\n::özet\nx\n::'), ['ozet-yeri']);
});

// --- Bloklar ve satırlar ---

test('satır sonları korunur', () => {
  assert.strictEqual(M.ayristir('bir\niki\n\nüç').cocuklar.length, 2);
  assert.ok(temiz('bir\niki').includes('bir<br>\niki'));
});

test('iç içe ve karışık listeler', () => {
  const b = M.ayristir('- a\n  - b\n  + c\n- d\n[x] bitti\n[X] büyük');
  assert.strictEqual(b.cocuklar.length, 2);
  const [madde, gorev] = b.cocuklar;
  assert.strictEqual(madde.ogeler.length, 2);
  assert.deepStrictEqual(madde.ogeler[0].alt.map((l) => l.cesit), ['madde', 'sirali']);
  assert.deepStrictEqual(gorev.ogeler.map((o) => o.durum), ['bitti', 'bitti']);
});

test('çok satırlı liste maddesi', () => {
  const b = sade('- birinci madde\n  devamı burada\n- ikinci\nparagraf');
  const [liste, paragraf] = b.cocuklar;
  assert.strictEqual(liste.ogeler[0].satirlar.length, 2);
  assert.strictEqual(liste.ogeler[0].satirlar[1][0].deger, 'devamı burada');
  assert.strictEqual(paragraf.tur, 'paragraf');
  assert.ok(temiz('- a\n  b').includes('<li>a<br>\nb</li>'));
});

test('diyalog', () => {
  const b = M.ayristir('@Ece: Selam.\n~ düşünce\n(kapı açılır)\n-> Bin => gemi\n-> Dön');
  assert.deepStrictEqual(turler(b.cocuklar), ['replik', 'dusunce', 'yon', 'secimler']);
  assert.strictEqual(b.cocuklar[0].kisi, 'Ece');
  assert.deepStrictEqual(b.cocuklar[3].ogeler.map((o) => o.hedef), ['gemi', null]);
});

test('boşluklu karakter adı: _ ile yazılır, boşlukla görünür', () => {
  const b = M.ayristir('::kişi Yaşlı Bekçi\nyaş: 70\n::\n@Yaşlı_Bekçi: Kim var orada?\nBak @Yaşlı_Bekçi geldi.');
  assert.ok(b.kisiler['Yaşlı_Bekçi']);
  const h = M.html(b);
  assert.ok(h.includes('<span class="mrk-konusan" data-kisi="Yaşlı_Bekçi">Yaşlı Bekçi</span>'));
  assert.ok(h.includes('@Yaşlı Bekçi</span>'));
  assert.ok(h.includes('<aside class="mrk-kisi-karti" data-kisi="Yaşlı_Bekçi">'));
});

test('seçenek yazılışları ve bozuk seçenek', () => {
  assert.strictEqual(sade('-> Git=>gemi').cocuklar[0].ogeler[0].hedef, 'gemi');
  assert.deepStrictEqual(kodlar('-> a => b c'), ['secenek-bozuk']);
  assert.strictEqual(sade('-> Neden ?').cocuklar[0].ogeler[0].icerik[0].deger, 'Neden ?');
});

test('iç içe bloklar', () => {
  const b = M.ayristir('::sahne liman\n::not\niç\n::\ndış\n::\nsonra');
  assert.deepStrictEqual(turler(b.cocuklar), ['blok', 'paragraf']);
  assert.deepStrictEqual(turler(b.cocuklar[0].cocuklar), ['blok', 'paragraf']);
});

test('blok adları büyük/küçük harf ve Türkçe harf fark etmez', () => {
  const b = M.ayristir('::cekmece\na\n::\n::Ozet\nb\n::\n::UYARI\nc\n::\n::Kisi Ece\n::\n::sutunlar\nx\n::');
  assert.deepStrictEqual(b.cocuklar.map((d) => d.ad), ['çekmece', 'özet', 'uyarı', 'kişi', 'sütunlar']);
  assert.ok(!temiz('::cekmece\ngizli\n::').includes('gizli'));
});

test('kapanmamış blok ve fazla kapanış uyarı verir', () => {
  const b = M.ayristir('::not\niç\n\nsonra paragraf');
  assert.strictEqual(b.cocuklar[0].cocuklar.length, 2);
  assert.deepStrictEqual(M.kontrol(b).map((u) => [u.kod, u.satir]), [['blok-kapanmadi', 1]]);
  assert.deepStrictEqual(kodlar('a\n::\nb'), ['fazla-kapanis']);
  assert.deepStrictEqual(kodlar('::kod\nx'), ['blok-kapanmadi']);
});

test('kod bloğu içindeki ::ad satırları sayılır, ::std::cout sayılmaz', () => {
  const b = M.ayristir('::kod\n::ad\niç\n::\n::\nsonra');
  assert.strictEqual(b.cocuklar[0].metin, '::ad\niç\n::');
  assert.strictEqual(b.cocuklar[1].tur, 'paragraf');
  const c = M.ayristir('::kod cpp\n::std::cout << 1;\n::\n\nSonraki\n= Başlık');
  assert.strictEqual(c.cocuklar[0].metin, '::std::cout << 1;');
  assert.deepStrictEqual(turler(c.cocuklar), ['blok', 'paragraf', 'baslik']);
  assert.deepStrictEqual(M.kontrol(c), []);
});

test('tablo hücreleri kodun içindeki | ile bölünmez', () => {
  const t = M.ayristir('::tablo\nA | B\n`x | y` | *z*\n::').cocuklar[0];
  assert.deepStrictEqual([t.tur, t.ad], ['blok', 'tablo']);
  assert.strictEqual(t.baslik.length, 2);
  assert.strictEqual(t.satirlar[0][0][0].deger, 'x | y');
  assert.strictEqual(t.satirlar[0][1][0].tur, 'kalin');
});

test('tanınmayan blok genel kutu olur', () => {
  assert.ok(temiz('::harita kuzey\nx\n::').includes('data-blok="harita"'));
});

test('kendi blok türün', () => {
  const sonuc = M.html(M.ayristir('::harita kuzey\nx\n::'), {
    bloklar: { harita: (d, ic, arg) => `<figure>${arg}</figure>` },
  });
  assert.ok(sonuc.includes('<figure>kuzey</figure>'));
});

test('HTML kaçışı', () => {
  assert.ok(temiz('<script>').includes('&lt;script&gt;'));
});

test('meta: tek ve en başta', () => {
  assert.deepStrictEqual(kodlar('::meta\na: 1\n::\nmetin'), []);
  assert.deepStrictEqual(kodlar('metin\n\n::meta\na: 1\n::'), ['meta-yeri']);
  assert.deepStrictEqual(kodlar('::meta\na: 1\n::\n::meta\nb: 2\n::'), ['meta-ikinci']);
  assert.strictEqual(M.ayristir('::meta\nhedef: 2.500\n::').meta.hedef, '2.500');
  assert.strictEqual(M.istatistik(M.ayristir('::meta\nhedef: 2.500\n::')).hedef, 2500);
});

// --- Konum ---

test('satır numaraları', () => {
  const b = M.ayristir('::meta\na: 1\n::\n= Başlık\n\nbir\n;; yorum\niki >> not\n::sahne\n@Ece: ??\n::');
  const [baslik, paragraf, sahne] = b.cocuklar;
  assert.strictEqual(baslik.satir, 4);
  assert.deepStrictEqual(paragraf.satirNolari, [6, 8]);
  assert.strictEqual(paragraf.satirlar[1][1].satir, 8); // kenar notu
  assert.strictEqual(sahne.satir, 9);
  assert.strictEqual(sahne.cocuklar[0].icerik[0].satir, 10); // boşluk
});

test('her düğümün aralığı kaynaktaki yerini gösterir', () => {
  const metin = 'x\n\n  Bak *kalın* ve {a | b} ile [[not]]\n::sahne liman: gece\n-> Git => liman ?x\n::';
  const b = M.ayristir(metin);
  const parca = (d) => metin.slice(d.ara[0], d.ara[1]);
  const [, p, s] = b.cocuklar;
  const ic = p.satirlar[0];
  assert.strictEqual(parca(ic.find((d) => d.tur === 'kalin')), '*kalın*');
  assert.strictEqual(parca(ic.find((d) => d.tur === 'alternatif')), '{a | b}');
  assert.strictEqual(parca(ic.find((d) => d.tur === 'baglanti')), '[[not]]');
  assert.strictEqual(parca(s), '::sahne liman: gece\n-> Git => liman ?x\n::');
  assert.strictEqual(parca(s.cocuklar[0].ogeler[0].icerik[0]), 'Git');
});

test('alternatifin ham hali ve numarası', () => {
  const d = M.ayristir('a {x | *y*} b {p | q}').cocuklar[0].satirlar[0];
  assert.strictEqual(d[1].ham, '{x | *y*}');
  assert.deepStrictEqual(d[1].hamSecenekler, ['x', '*y*']);
  assert.deepStrictEqual([d[1].altNo, d[3].altNo], [1, 2]);
});

test('JSON konum ve araç alanlarını varsayılan olarak atar', () => {
  const b = M.ayristir('a {x | y} >> n', { parcalar: true });
  const j = M.json(b);
  for (const alan of ['"satir"', '"ara"', '"tanilar"', '"parcalar"']) assert.ok(!j.includes(alan), alan);
  assert.ok(M.json(b, { konum: true }).includes('"satir"'));
  assert.strictEqual(JSON.parse(j).surum, '1.0');
});

test('html konum seçeneği', () => {
  assert.ok(M.html(M.ayristir('\n= B'), { konum: true }).includes('<h1 data-satir="2"'));
});

// --- Renklendirme parçaları ---

test('parçalar iç içe ve kaynakla uyumlu', () => {
  const metin = '= Başlık [taslak]\n*kalın /italik/* ve {a | b} >> not\n::kod\n*değil*\n::';
  const p = M.ayristir(metin, { parcalar: true }).parcalar;
  const bul = (tur) => p.filter((x) => x[2] === tur).map((x) => metin.slice(x[0], x[1]));
  assert.deepStrictEqual(bul('kalin'), ['*kalın /italik/*']);
  assert.deepStrictEqual(bul('italik'), ['/italik/']);
  assert.deepStrictEqual(bul('durum'), ['[taslak]']);
  assert.deepStrictEqual(bul('kod'), ['*değil*']);
  assert.deepStrictEqual(bul('not'), ['>> not']);
});

test('parser\'ın tanımadığı şey renklenmez', () => {
  const metin = 'a~~b~~ x !!y!!z {Ece: merhaba}';
  const p = M.ayristir(metin, { parcalar: true }).parcalar;
  assert.deepStrictEqual(p, []);
});

test('renklendirici metni bozmadan sarar', () => {
  const V = require('./vurgulayici.js');
  const metin = fs.readFileSync(path.join(__dirname, 'SPEC.mrk'), 'utf8').replace(/\r\n?/g, '\n');
  const satirlar = V.satirlar(metin);
  assert.strictEqual(satirlar.length, metin.split('\n').length);
  const coz = (h) => h.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  assert.strictEqual(satirlar.map(coz).join('\n'), metin);
  assert.strictEqual(V.tekSatir('a *b* c'), 'a <span class="v-kalin"><span class="v-isaret">*</span>b<span class="v-isaret">*</span></span> c');
});

// --- Etkileşimli hikâye ---

test('bayrak satırı', () => {
  const b = sade('$anahtar\n$altın = 5\n$E = mc^2$');
  assert.deepStrictEqual(b.cocuklar[0], { tur: 'bayrak', ad: 'anahtar', deger: null });
  assert.deepStrictEqual(b.cocuklar[1], { tur: 'bayrak', ad: 'altın', deger: '5' });
  assert.strictEqual(b.cocuklar[2].tur, 'paragraf'); // içinde ikinci $ var: matematik
  assert.ok(!temiz('$anahtar').includes('anahtar'));
});

test('bayrak değeri metinde {$ad} ile görünür', () => {
  const h = temiz('::sahne a\n$altın = 5\nCebinde {$altın} altın var.\n$altın = 3\nŞimdi {$altın}.\n::');
  assert.ok(h.includes('Cebinde 5 altın var.'));
  assert.ok(h.includes('Şimdi 3.'));
  assert.deepStrictEqual(kodlar('$altın = 5\n{$altın}'), []);
});

test('koşullu seçenek', () => {
  const o = sade('-> Kapıyı aç => kapi ?anahtar ?!lanet\n-> Bekle ?yorgun').cocuklar[0].ogeler;
  assert.strictEqual(o[0].hedef, 'kapi');
  assert.deepStrictEqual(o[0].kosullar, [{ ad: 'anahtar', degil: false }, { ad: 'lanet', degil: true }]);
  assert.strictEqual(o[1].hedef, null);
  assert.deepStrictEqual(o[1].kosullar, [{ ad: 'yorgun', degil: false }]);
});

test('sahne adı ve tarifi', () => {
  const [a, b, c] = M.ayristir('::sahne liman: gece, liman\n::\n::sahne fener\n::\n::sahne gece, liman\n::').cocuklar;
  assert.deepStrictEqual([a.kimlik, a.arg], ['liman', 'gece, liman']);
  assert.deepStrictEqual([b.kimlik, b.arg], ['fener', null]);
  assert.deepStrictEqual([c.kimlik, c.arg], [undefined, 'gece, liman']);
  assert.ok(temiz('::sahne liman: gece\n::').includes('id="sahne-liman"'));
});

test('oyun: başlangıç, koşullar, hedefsiz seçenek, geri, son', () => {
  const metin = [
    '::meta', 'ad: Ece', '::',
    '::sahne liman: gece', '{$ad} limanda.', '-> Fenere git => fener', '-> Bekle', '::',
    '::sahne iskele', '$yorgun', '-> Fenere git => fener', '::',
    '::sahne fener', '-> Kapıyı aç => son ?anahtar', '-> Kapıyı kır => son ?!anahtar', '-> Dinlen ?yorgun', '::',
    '::sahne son', 'Bitti.', '::',
  ].join('\n');
  const o = M.oyun(M.ayristir(metin));
  assert.strictEqual(o.sahne.kimlik, 'liman');
  assert.ok(o.html().includes('Ece limanda.'));
  assert.deepStrictEqual(o.secenekler().map((s) => s.metin), ['Fenere git', 'Bekle']);
  o.sec(1); // hedefsiz: sıradaki sahne
  assert.strictEqual(o.sahne.kimlik, 'iskele');
  assert.strictEqual(o.bayraklar.yorgun, '');
  o.sec(0);
  assert.deepStrictEqual(o.secenekler().map((s) => s.metin), ['Kapıyı kır', 'Dinlen']);
  o.geri();
  o.geri();
  assert.strictEqual(o.sahne.kimlik, 'liman');
  assert.ok(!('yorgun' in o.bayraklar));
  o.sec(0);
  assert.deepStrictEqual(o.secenekler().map((s) => s.metin), ['Kapıyı kır']);
  o.sec(o.secenekler()[0].no);
  assert.strictEqual(o.sahne.kimlik, 'son');
  assert.ok(o.bitti);
});

test('çekmecedeki bayrak ve seçenek hikâyeye girmez', () => {
  const h = M.hikaye(M.ayristir('::sahne a\n::çekmece\n$gizli\n-> Eski yol => b\n::\n-> Yeni yol => b\n::\n::sahne b\n::'));
  assert.deepStrictEqual(h.sahneler[0].secenekler.map((s) => s.metin), ['Yeni yol']);
  assert.deepStrictEqual(h.sahneler[0].bayraklar, []);
  assert.deepStrictEqual(kodlar('::sahne a\n::çekmece\n$gizli\n::\n-> x ?gizli\n::'), ['bayrak-yok']);
});

test('dosya dahil etme', () => {
  const dosyalar = {
    'kitap/bolumler/1.mrk': '::meta\nbaşlık: ezilmemeli\nyazar: Ece\n::\n= Bir\n![[../ortak.mrk]]',
    'kitap/ortak.mrk': '::kişi Ece\n::\n::sahne liman\n::',
    'kitap/dongu.mrk': '![[dongu.mrk]]',
  };
  const oku = (yol) => dosyalar[yol] ?? null;
  const b = M.ayristir('::meta\nbaşlık: Kitap\n::\n![[bolumler/1.mrk]]\n![[yok.mrk]]\n![[dongu.mrk]]', { dosya: 'kitap/ana.mrk', dahilOku: oku });
  const [bir, yok, dongu] = b.cocuklar;
  assert.strictEqual(bir.yol, 'kitap/bolumler/1.mrk');
  assert.strictEqual(bir.cocuklar[1].cocuklar[0].ad, 'kişi');
  assert.deepStrictEqual([b.meta['başlık'], b.meta.yazar], ['Kitap', 'Ece']);
  assert.ok(b.kisiler.Ece);
  assert.strictEqual(yok.hata, 'bulunamadı');
  assert.strictEqual(dongu.cocuklar[0].hata, 'döngü');
  assert.strictEqual(M.ayristir('![[x.mrk]]').cocuklar[0].hata, 'okunamıyor');
  assert.strictEqual(M.ayristir('![[x.mrk]]', { dahilOku: () => { throw new Error('izin yok'); } }).cocuklar[0].hata, 'bulunamadı');
  assert.ok(M.sahneler(b).has('liman'));
  assert.strictEqual(M.hikaye(b).sahneler[0].dosya, 'kitap/ortak.mrk');
});

test('kontrol uyarıları', () => {
  const metin = [
    '::sahne a', '-> git => b', '-> kır => yok ?anahtar', '::',
    '::sahne b', '$anahtar', '-> aç => a ?anahtar ?hayalet', '::',
    '::sahne b', '::',
    '{$tanimsiz} {$anahtar}',
  ].join('\n');
  const mesajlar = M.kontrol(M.ayristir(metin)).map((u) => `${u.satir}: ${u.mesaj}`);
  assert.deepStrictEqual(mesajlar, [
    '3: "yok" adında bir sahne yok',
    '5: "b" adında birden fazla sahne var',
    '7: "hayalet" bayrağı hiçbir yerde konmuyor',
    '9: "b" adında birden fazla sahne var',
    '9: "b" sahnesine hiçbir yoldan ulaşılmıyor',
    '11: {$tanimsiz} tanımlı değil',
  ]);
});

test('kontrol görselleri arayabilir', () => {
  const b = M.ayristir('![[var.png]] ![[yok.png]] ![[https://x.com/a.png]]', { dosya: 'k/ana.mrk' });
  const u = M.kontrol(b, { dosya: 'k/ana.mrk', dosyaVar: (y) => y === 'k/var.png' });
  assert.deepStrictEqual(u.map((x) => x.mesaj), ['yok.png: görsel bulunamadı']);
});

test('başka bir meta ile çizmek: bayraklar yine üstüne yazar', () => {
  const b = M.ayristir('::sahne a\n$altın = 0\nCebinde {$altın} altın.\n::');
  assert.ok(M.html(b, { meta: { altın: '2' } }).includes('Cebinde 0 altın.'));
  assert.ok(M.html(M.ayristir('{$ad} geldi.'), { meta: { ad: 'Ece' } }).includes('Ece geldi.'));
});

test('oynatırken değişkenler meta\'nın üstüne yazılır', () => {
  const b = M.ayristir('::meta\naltın: 0\n::\n{$altın} altın');
  assert.ok(M.html(b, { degiskenler: { altın: '5' } }).includes('5 altın'));
});

// --- İstatistik ---

test('istatistik', () => {
  const ist = M.istatistik(M.ayristir('::meta\nhedef: 100\n::\nbir iki {üç | dört beş} ~~altı~~ ?? >> not\n>? soru'));
  assert.strictEqual(ist.kelime, 3);
  assert.strictEqual(ist.hedef, 100);
  assert.deepStrictEqual([ist.notlar, ist.sorular, ist.bosluklar, ist.cizikler, ist.alternatifler], [1, 1, 1, 1, 1]);
});

test('çekmece ve özet temizde yok, kelimeye girmez', () => {
  const metin = 'bir iki\n\n::çekmece\nüç dört beş\n::\n::özet\naltı\n::';
  assert.ok(!temiz(metin).includes('üç'));
  assert.ok(!temiz(metin).includes('altı'));
  assert.ok(calisma(metin).includes('mrk-cekmece'));
  const ist = M.istatistik(M.ayristir(metin));
  assert.deepStrictEqual([ist.kelime, ist.cekmeceler], [2, 1]);
});

test('bölüm başına kelime ve son tarih', () => {
  const ist = M.istatistik(M.ayristir('::meta\nhedef: 110\nson: 2026-12-20\n::\n= Bir\naz kelime\n== İki\nüç dört beş'), { bugun: new Date(2026, 11, 11) });
  assert.deepStrictEqual(ist.bolumler.map((b) => [b.metin, b.kelime, b.satir]), [['Bir', 3, 5], ['İki', 4, 7]]);
  assert.strictEqual(ist.kalanGun, 10);
  assert.strictEqual(ist.gunluk, 11); // (110 - 7) / 10, yukarı yuvarlanır
});

test('karakter kartı', () => {
  const b = M.ayristir('::kişi Ece\nyaş: 24\nmemleket: Kuzey\nDenizden korkar.\n::\n@Ece: Selam');
  assert.deepStrictEqual(b.kisiler.Ece.alanlar, { yaş: '24', memleket: 'Kuzey' });
  assert.strictEqual(b.cocuklar[0].cocuklar[0].tur, 'paragraf');
  const h = temiz('::kişi Ece\nyaş: 24\n::\n@Ece: Selam');
  assert.ok(h.includes('<aside class="mrk-kisi-karti" data-kisi="Ece">'));
  assert.ok(h.includes('<span class="mrk-konusan" data-kisi="Ece">'));
});

test('zaman çizelgesi', () => {
  const z = sade('::zaman\n412 | Liman kuruldu\n419 | Fener *yandı*\n::').cocuklar[0];
  assert.strictEqual(z.olaylar.length, 2);
  assert.strictEqual(z.olaylar[0].tarih[0].deger, '412');
  assert.strictEqual(z.olaylar[1].olay[1].tur, 'kalin');
});

test('sütunlar ve satır numaraları', () => {
  const b = M.ayristir('x\n::sütunlar\nsol\n::not\niç\n||\n::\n||\nsağ\n::\nson');
  const s = b.cocuklar[1];
  assert.deepStrictEqual([s.tur, s.ad], ['blok', 'sütunlar']);
  assert.strictEqual(s.sutunlar.length, 2); // not bloğunun içindeki || bölmez
  assert.strictEqual(s.sutunlar[1][0].satir, 9);
  assert.strictEqual(b.cocuklar[2].satirlar[0][0].deger, 'son');
});

test('matematik bloğu ve çizici', () => {
  const b = M.ayristir('::matematik\n\\frac{1}{2}\n::');
  assert.deepStrictEqual(sade('::matematik\n\\frac{1}{2}\n::').cocuklar[0], { tur: 'blok', ad: 'matematik', tex: '\\frac{1}{2}' });
  const h = M.html(b, { matematik: (tex, blok) => `[${blok ? 'B' : 'S'}:${tex}]` });
  assert.ok(h.includes('[B:\\frac{1}{2}]'));
  assert.ok(temiz('$x$').includes('mrk-matematik-cig'));
});

// --- Dayanıklılık ---

test('kapanışı olmayan çok sayıda işaret yavaşlatmaz', () => {
  for (const parca of ['*a ', ' /a', '^[', '{', '`', '$a ', '[[']) {
    const metin = parca.repeat(20000);
    const t0 = Date.now();
    M.ayristir(metin, { parcalar: true });
    assert.ok(Date.now() - t0 < 1500, `"${parca}" ${Date.now() - t0} ms`);
  }
});

test('boş metin, CRLF ve BOM', () => {
  assert.deepStrictEqual(M.ayristir('').cocuklar, []);
  assert.strictEqual(M.ayristir('= A\r\n\r\nb').cocuklar.length, 2);
  assert.strictEqual(M.ayristir('\uFEFF= A').cocuklar[0].tur, 'baslik');
});

// --- Dil özellikleri (dil.js) ve dil sunucusu (lsp.js) ---

const Dil = require('./dil.js');
const HIKAYE = [
  '::meta', 'kahraman: Ece', '::', '',
  '= Kitap', '', '== Bir', '',
  '::kişi Yaşlı Bekçi', 'yaş: 70', '::', '',
  '::sahne liman: gece', '@Yaşlı_Bekçi: Selam {$kahraman}.', '$anahtar', '-> Git => fener ?anahtar', '::', '',
  '::sahne fener', 'Son.', '::',
].join('\n');
const yerBul = (metin, parca, kayma = 0) => metin.indexOf(parca) + kayma;

test('dil: semboller iç içe', () => {
  const b = M.ayristir(HIKAYE, { parcalar: true });
  const s = Dil.semboller(b);
  assert.strictEqual(s[0].ad, 'Kitap');
  assert.strictEqual(s[0].cocuklar[0].ad, 'Bir');
  assert.deepStrictEqual(s[0].cocuklar[0].cocuklar.map((x) => [x.tur, x.ad]), [['kisi', 'Yaşlı Bekçi'], ['sahne', 'liman'], ['sahne', 'fener']]);
});

test('dil: tanıma gitme', () => {
  const b = M.ayristir(HIKAYE, { parcalar: true });
  const parca = (t) => HIKAYE.slice(t.ara[0], t.ara[1]);
  assert.strictEqual(parca(Dil.tanim(b, HIKAYE, yerBul(HIKAYE, '=> fener', 4))).split('\n')[0], '::sahne fener');
  assert.strictEqual(parca(Dil.tanim(b, HIKAYE, yerBul(HIKAYE, '?anahtar', 2))), '$anahtar');
  assert.strictEqual(parca(Dil.tanim(b, HIKAYE, yerBul(HIKAYE, '{$kahraman}', 3))), 'kahraman:');
  assert.strictEqual(parca(Dil.tanim(b, HIKAYE, yerBul(HIKAYE, '@Yaşlı_Bekçi:', 2))).split('\n')[0], '::kişi Yaşlı Bekçi');
  assert.strictEqual(Dil.tanim(b, HIKAYE, yerBul(HIKAYE, 'Son.')), null);
});

test('dil: tamamlama', () => {
  const b = M.ayristir(HIKAYE, { parcalar: true });
  const dene = (metin) => {
    const t = Dil.tamamla(M.ayristir(metin), metin, metin.length);
    return t ? t.ogeler.map((o) => o.ekle) : [];
  };
  assert.deepStrictEqual(dene(HIKAYE + '\n-> Dön => li'), ['liman', 'fener']);
  assert.deepStrictEqual(dene(HIKAYE + '\n-> Dön => liman ?an'), ['kahraman', 'anahtar']);
  assert.deepStrictEqual(dene(HIKAYE + '\n{$ka'), ['kahraman}', 'anahtar}']);
  assert.deepStrictEqual(dene(HIKAYE + '\n@Ya'), ['Yaşlı_Bekçi: ']);
  assert.ok(dene('::sü').includes('sütunlar'));
  assert.deepStrictEqual(dene('== Bölüm [ta'), ['taslak]', 'gözden geçir]', 'bitti]']);
  assert.ok(b);
});

test('dil: üstüne gelince', () => {
  const b = M.ayristir(HIKAYE, { parcalar: true });
  assert.ok(Dil.ustune(b, HIKAYE, yerBul(HIKAYE, '@Yaşlı_Bekçi:', 3)).metin.includes('yaş: 70'));
  assert.ok(Dil.ustune(b, HIKAYE, yerBul(HIKAYE, '{$kahraman}', 3)).metin.includes('meta: Ece'));
  assert.ok(Dil.ustune(b, HIKAYE, yerBul(HIKAYE, '=> fener', 4)).metin.includes('sahne fener'));
});

test('dil: katlama ve renk parçaları', () => {
  const b = M.ayristir(HIKAYE, { parcalar: true });
  const k = Dil.katlama(b, HIKAYE);
  assert.ok(k.some((r) => r.bas === 12 && r.son === 16)); // liman sahnesi
  assert.ok(k.some((r) => r.bas === 4)); // Kitap başlığı
  const p = Dil.anlamParcalari(b, HIKAYE);
  for (let i = 1; i < p.length; i++) assert.ok(p[i][0] >= p[i - 1][1], 'çakışan parça');
  for (const [a, z] of p) assert.ok(!HIKAYE.slice(a, z).includes('\n'), 'satırı aşan parça');
  const tur = (s) => Dil.TURLER[p.find(([a]) => a === HIKAYE.indexOf(s))[2]];
  assert.strictEqual(tur('{$kahraman}'), 'degisken');
  assert.strictEqual(tur('$anahtar'), 'bayrak');
});

test('dil: bölüm dosyası kitabın içinden görülür', () => {
  const dosyalar = new Map([
    ['k/kitap.mrk', '::meta\nkahraman: Ece\n::\n= Kitap\n![[b/1.mrk]]\n![[b/2.mrk]]'],
    ['k/b/1.mrk', '::sahne bir\n{$kahraman} uyandı.\n-> İlerle => iki\n-> Kaybol => hayalet\n::'],
    ['k/b/2.mrk', '::sahne iki\nSon.\n::'],
    ['k/notlar.mrk', 'ilgisiz'],
  ]);
  assert.strictEqual(Dil.anaBelgeBul('k/b/1.mrk', dosyalar), 'k/kitap.mrk');
  assert.strictEqual(Dil.anaBelgeBul('k/notlar.mrk', dosyalar), null);
  const metin = dosyalar.get('k/b/1.mrk');
  // Tek başına: kahraman ve iki bilinmez
  const yalniz = Dil.tanilar(M.ayristir(metin), {}, metin).map((u) => u.kod).sort();
  assert.deepStrictEqual(yalniz, ['degisken-yok', 'sahne-yok', 'sahne-yok']);
  // Kitabın içinden: sadece gerçekten olmayan sahne kalır
  const kok = M.ayristir(dosyalar.get('k/kitap.mrk'), { dosya: 'k/kitap.mrk', dahilOku: (y) => dosyalar.get(y) ?? null });
  const b = Dil.baglam(kok, 'k/b/1.mrk', 'k/kitap.mrk', dosyalar.get('k/kitap.mrk'));
  const u = Dil.tanilar(b, {}, metin);
  assert.deepStrictEqual(u.map((x) => [x.kod, x.satir]), [['sahne-yok', 4]]);
  assert.strictEqual(metin.slice(u[0].ara[0], u[0].ara[1]), '-> Kaybol => hayalet');
  // Başka bölümdeki sahneye ve ana dosyadaki meta'ya gitme
  assert.deepStrictEqual(Dil.tanim(b, metin, metin.indexOf('=> iki') + 4), { dosya: 'k/b/2.mrk', satir: 1 });
  assert.deepStrictEqual(Dil.tanim(b, metin, metin.indexOf('{$kahraman}') + 3), { dosya: 'k/kitap.mrk', satir: 2 });
  // Bu dosyadaki sahne aynı dosyada bulunur
  assert.deepStrictEqual(Dil.tanim(b, metin + '\n-> x => bir', metin.length + 9).dosya, null);
  // Tamamlama kitabın bütün sahnelerini bilir
  const t = Dil.tamamla(b, metin + '\n-> Dön => ', metin.length + 10);
  assert.deepStrictEqual(t.ogeler.map((o) => o.ekle), ['bir', 'iki']);
});

test('dil sunucusu: protokol üzerinden', () => {
  const { spawnSync } = require('child_process');
  const uri = require('url').pathToFileURL(path.join(__dirname, 'deneme.mrk')).href;
  const mesajlar = [
    { id: 1, method: 'initialize', params: { capabilities: {} } },
    { method: 'initialized', params: {} },
    { method: 'textDocument/didOpen', params: { textDocument: { uri, languageId: 'murekkep', version: 1, text: HIKAYE } } },
    { id: 2, method: 'textDocument/documentSymbol', params: { textDocument: { uri } } },
    { id: 3, method: 'textDocument/definition', params: { textDocument: { uri }, position: { line: 15, character: 11 } } },
    { id: 4, method: 'textDocument/semanticTokens/full', params: { textDocument: { uri } } },
    { id: 5, method: 'murekkep/onizleme', params: { textDocument: { uri }, mod: 'calisma', baglanti: { komut: 'murekkep_eylem', gorunum: 7 } } },
    { id: 6, method: 'textDocument/completion', params: { textDocument: { uri }, position: { line: 15, character: 11 } } },
  ];
  const girdi = mesajlar.map((m) => {
    const g = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...m }), 'utf8');
    return `Content-Length: ${g.length}\r\n\r\n${g.toString('utf8')}`;
  }).join('');
  const r = spawnSync(process.execPath, [path.join(__dirname, 'lsp.js'), '--stdio'], { input: girdi, timeout: 10000 });
  const cikti = r.stdout.toString('utf8');
  const yanitlar = {};
  for (const parca of cikti.split(/Content-Length: \d+\r\n\r\n/).filter(Boolean)) {
    const m = JSON.parse(parca);
    if (m.id) yanitlar[m.id] = m.result;
  }
  assert.ok(yanitlar[1].capabilities.semanticTokensProvider.legend.tokenTypes.includes('baslik'));
  assert.strictEqual(yanitlar[2][0].name, 'Kitap');
  assert.strictEqual(yanitlar[3].range.start.line, 18); // ::sahne fener
  assert.strictEqual(yanitlar[4].data.length % 5, 0);
  assert.ok(yanitlar[5].html.includes('YAŞLI BEKÇİ'));
  assert.ok(yanitlar[5].html.includes('subl:murekkep_eylem'));
  assert.ok(Array.isArray(yanitlar[6].items));
});

// --- Belgeler: spec ve örnek uyarısız ayrışmalı ---

for (const dosya of ['SPEC.mrk', 'ornek/Liman Gecesi.mrk', 'ornek/kitap/kitap.mrk']) {
  test(`${dosya} uyarısız`, () => {
    const yol = path.join(__dirname, dosya).replace(/\\/g, '/');
    const b = M.ayristir(fs.readFileSync(yol, 'utf8'), { dosya: yol, dahilOku: dosyaOku, parcalar: true });
    const uyarilar = M.kontrol(b, { dosya: yol, dosyaVar: (y) => fs.existsSync(y) }).map((u) => `${u.satir}: ${u.mesaj}`);
    assert.deepStrictEqual(uyarilar, []);
    // Parçalar düzgün iç içe olmalı: biri ötekinin içinde ya da tamamen dışında
    const yigin = [];
    for (const [bas, son] of b.parcalar) {
      while (yigin.length && yigin[yigin.length - 1] <= bas) yigin.pop();
      assert.ok(!yigin.length || son <= yigin[yigin.length - 1], `kesişen parça: ${bas}-${son}`);
      yigin.push(son);
    }
    M.html(b, { mod: 'calisma' });
  });
}

console.log(`\n${gecen} test geçti${kalan ? `, ${kalan} test kaldı` : ''}.`);
process.exit(kalan ? 1 : 0);
