// Diskteki Mürekkep dosyaları için yardımcılar (sadece Node: dil sunucusu, VS Code, komut satırı).
//
// anaBelge(yol, oku): bu dosya bir kitabın bölümüyse kitabın ana dosyasını bulur.
// Bakılan yerler: dosyanın klasörü ve iki üst klasörü (sadece içlerindeki dosyalar), bir de
// bir üst klasörün alt klasörleri (kardeş klasörler). İçlerinden biri ![[...]] ile bu dosyayı
// doğrudan ya da dolaylı dahil ediyorsa en üstteki odur. Kimse etmiyorsa null.
//
// oku(yol) -> metin: editörde açık dosyaların güncel halini vermek için (yoksa diskten okunur).

'use strict';

const fs = require('fs');
const path = require('path');
const D = require('./dil.js');

const ileriEgik = (y) => y.replace(/\\/g, '/');

function klasordekiler(dizin) {
  try { return fs.readdirSync(dizin, { withFileTypes: true }); } catch (e) { return []; }
}

function anaBelge(yol, oku) {
  const okuyucu = oku || ((y) => { try { return fs.readFileSync(y, 'utf8'); } catch (e) { return null; } });
  const d0 = path.dirname(yol);
  const d1 = path.dirname(d0);
  const d2 = path.dirname(d1);
  const dizinler = new Set([d0, d1, d2]);
  for (const o of klasordekiler(d1)) {
    if (o.isDirectory() && !o.name.startsWith('.') && o.name !== 'node_modules') dizinler.add(path.join(d1, o.name));
  }
  const harita = new Map();
  for (const dizin of dizinler) {
    for (const o of klasordekiler(dizin)) {
      if (!o.isFile() || !o.name.endsWith('.mrk')) continue;
      const tam = path.join(dizin, o.name);
      const metin = okuyucu(ileriEgik(tam));
      if (metin && metin.includes('![[')) harita.set(ileriEgik(tam), metin);
    }
  }
  return D.anaBelgeBul(ileriEgik(yol), harita);
}

module.exports = { anaBelge };
