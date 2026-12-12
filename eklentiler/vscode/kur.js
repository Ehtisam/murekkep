// VS Code eklentisini kurar: node kur.js
//
// VS Code elle kopyalanan klasörleri tanımıyor; eklenti bir .vsix paketiyle kurulmalı.
// Bu betik:
//   1. Bu klasörden küçük bir .vsix paketi yapar (dış paket gerekmez; ZIP'i epub.js yazar)
//   2. "code --install-extension" ile kurar
//   3. Kurulan klasörü bu klasöre bağlantıyla (junction) değiştirir; böylece repodaki
//      değişiklik doğrudan yansır, yeniden kurmak gerekmez (VS Code penceresini yeniden yüklemek yeter)
//
// code komutu bulunamazsa yolunu ver: node kur.js "C:/.../Microsoft VS Code/bin/code.cmd"

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { zip } = require('../../epub.js');

const burasi = __dirname;
const paket = JSON.parse(fs.readFileSync(path.join(burasi, 'package.json'), 'utf8'));
const kimlik = `${paket.publisher}.${paket.name}`;
const kac = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// 1. Paket
const manifest = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="${paket.name}" Version="${paket.version}" Publisher="${paket.publisher}" />
    <DisplayName>${kac(paket.displayName)}</DisplayName>
    <Description xml:space="preserve">${kac(paket.description)}</Description>
    <Categories>Programming Languages</Categories>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${paket.engines.vscode}" />
    </Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code" /></Installation>
  <Dependencies />
  <Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" /></Assets>
</PackageManifest>
`;
const turler = `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension=".json" ContentType="application/json" /><Default Extension=".js" ContentType="application/javascript" /><Default Extension=".vsixmanifest" ContentType="text/xml" /></Types>
`;
const dosyalar = ['package.json', 'eklenti.js', 'dil-ayarlari.json'];
const vsix = path.join(os.tmpdir(), `${kimlik}-${paket.version}.vsix`);
fs.writeFileSync(vsix, zip([
  { ad: '[Content_Types].xml', veri: turler },
  { ad: 'extension.vsixmanifest', veri: manifest },
  ...dosyalar.map((d) => ({ ad: 'extension/' + d, veri: fs.readFileSync(path.join(burasi, d)) })),
]));

// 2. Kurulum
const code = process.argv[2] || (process.platform === 'win32' ? 'code.cmd' : 'code');
try {
  // Windows'ta .cmd dosyası kabukla çalışır; boşluklu yollar tırnak ister
  const t = (x) => (process.platform === 'win32' && /\s/.test(x) ? `"${x}"` : x);
  execFileSync(t(code), [t('--install-extension'), t(vsix), '--force'], { stdio: 'inherit', shell: process.platform === 'win32' });
} catch (e) {
  console.error(`Kurulamadı. code komutunun yolunu ver: node kur.js "<yol>/code.cmd"\n${e.message}`);
  process.exit(1);
}
fs.rmSync(vsix, { force: true });

// 3. Kurulan klasör yerine bu klasöre bağlantı
const hedef = path.join(os.homedir(), '.vscode', 'extensions', `${kimlik}-${paket.version}`);
if (!fs.existsSync(hedef)) {
  console.error(`Kurulan klasör bulunamadı: ${hedef}\nEklenti kuruldu ama repoya bağlanmadı; değişiklikten sonra yeniden kur.`);
  process.exit(1);
}
fs.rmSync(hedef, { recursive: true, force: true });
fs.symlinkSync(burasi, hedef, 'junction');
console.log(`Kuruldu: ${hedef} -> ${burasi}\nVS Code'da: Ctrl+Shift+P > "Developer: Reload Window"`);
