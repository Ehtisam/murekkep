// Obsidian eklentisini derler. Obsidian bir eklentide üç dosya bekler: main.js, styles.css,
// manifest.json. Bu betik onları ./murekkep/ klasörüne üretir:
//   main.js    = murekkep.js + vurgulayici.js + dil.js + eklenti.js (tek dosyada)
//   styles.css = gorunum.js'in belge kısmı (renkler Obsidian'ın temasından gelir) + stil.css
//   manifest.json = sürüm murekkep.js'ten
//
// Kullanım:
//   node derle.js                    sadece derle
//   node derle.js --kur "<kasa>"     derle ve kasanın eklenti klasörüne bağla (junction)
//
// Bağlantı kurulduktan sonra her derlemede Obsidian yeni hali görür; eklentiyi Obsidian'da
// kapatıp açmak (ya da Obsidian'ı yeniden başlatmak) yeter.

const fs = require('fs');
const path = require('path');

const burasi = __dirname;
const kok = path.join(burasi, '..', '..'); // murekkep/
const cikti = path.join(burasi, 'murekkep');

const oku = (yol) => fs.readFileSync(yol, 'utf8');

// Bir dosyayı yerel bir module nesnesiyle sarar; dosyanın UMD başlığı module.exports'a yazar.
const modulOlarak = (ad, kaynak) =>
  `var ${ad} = (function () {\n  var module = { exports: {} };\n  var exports = module.exports;\n${kaynak}\n  return module.exports;\n})();\n`;

function derle() {
  fs.mkdirSync(cikti, { recursive: true });

  const main =
    `/* Mürekkep Obsidian eklentisi. Bu dosya derle.js ile üretildi, elle değiştirme.\n` +
    `   Kaynaklar: murekkep/murekkep.js, vurgulayici.js, dil.js, eklentiler/obsidian/eklenti.js */\n` +
    `'use strict';\n` +
    `var obsidian = require('obsidian');\n\n` +
    modulOlarak('Murekkep', oku(path.join(kok, 'murekkep.js'))) +
    '\n' +
    modulOlarak('Vurgulayici', oku(path.join(kok, 'vurgulayici.js'))) +
    '\n' +
    modulOlarak('MurekkepDil', oku(path.join(kok, 'dil.js'))) +
    '\n' +
    oku(path.join(burasi, 'eklenti.js'));
  fs.writeFileSync(path.join(cikti, 'main.js'), main);

  // Görünümün sadece belge kısmı: renkler ve sayfa Obsidian'ın temasından gelir (stil.css eşler)
  const gorunum = require(path.join(kok, 'gorunum.js'));
  const stil = `/* derle.js ile üretildi, elle değiştirme. Kaynaklar: murekkep/gorunum.js, eklentiler/obsidian/stil.css */\n\n` + gorunum.belge.trim() + '\n\n' + oku(path.join(burasi, 'stil.css'));
  fs.writeFileSync(path.join(cikti, 'styles.css'), stil);

  // Sürüm tek yerde: murekkep.js
  const manifest = JSON.parse(oku(path.join(burasi, 'manifest.json')));
  manifest.version = require(path.join(kok, 'murekkep.js')).surum + '.0';
  fs.writeFileSync(path.join(cikti, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`Derlendi: ${cikti}`);
}

function kur(kasa) {
  if (!fs.existsSync(path.join(kasa, '.obsidian'))) {
    throw new Error(`Bu bir Obsidian kasası değil (.obsidian klasörü yok): ${kasa}`);
  }
  const eklentiler = path.join(kasa, '.obsidian', 'plugins');
  const hedef = path.join(eklentiler, 'murekkep');
  fs.mkdirSync(eklentiler, { recursive: true });
  if (fs.existsSync(hedef)) {
    // Bağlantı bu klasöre mi gidiyor, yoksa eski bir kopya mı?
    if (fs.realpathSync(hedef) === fs.realpathSync(cikti)) console.log(`Zaten kurulu: ${hedef}`);
    else console.log(`${hedef} var ama bu klasöre bağlı değil (eski bir kopya olabilir). Silip yeniden kur.`);
    return;
  }
  fs.symlinkSync(cikti, hedef, 'junction');
  console.log(`Bağlandı: ${hedef} -> ${cikti}`);
  console.log(`Obsidian'da: Ayarlar > Topluluk eklentileri > Mürekkep'i aç.`);
}

derle();
const i = process.argv.indexOf('--kur');
if (i !== -1) {
  const kasa = process.argv[i + 1];
  if (!kasa) throw new Error('--kur için kasa yolu ver');
  kur(path.resolve(kasa));
}
