// Mürekkep için VS Code eklentisi.
//
// Dil özellikleri dil.js'ten gelir (dil sunucusu da aynısını kullanır); burası sadece
// VS Code'un arayüzüne bağlar: renklendirme, uyarılar, başlık/sahne listesi, tanıma gitme,
// tamamlama, üstüne gelince bilgi, katlama, önizleme paneli ve dışa aktarma.
// Dış paket gerekmez.
//
// Kurulum: bu klasör ~/.vscode/extensions/ altına bağlantı (junction) olarak konur.
// Bağlantının gerçek yeri repodaki klasör; parser ve dil.js oradan iki üst klasörde.

'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const KOK = path.join(fs.realpathSync(__dirname), '..', '..');
const M = require(path.join(KOK, 'murekkep.js'));
const D = require(path.join(KOK, 'dil.js'));
const gorunum = require(path.join(KOK, 'gorunum.js'));
const { anaBelge } = require(path.join(KOK, 'klasor.js'));

let katex = null;
try { katex = require(path.join(KOK, 'kutuphane', 'katex', 'katex.min.js')); } catch (e) { /* formüller çiğ TeX olarak görünür */ }
const matematik = katex
  ? (tex, blok) => katex.renderToString(tex, { output: 'mathml', displayMode: blok, throwOnError: false })
  : undefined;

const DIL = { language: 'murekkep' };
const legend = new vscode.SemanticTokensLegend(D.TURLER, []);

// ------------------------------------------------------------------
// Belge önbelleği: her sürüm bir kez ayrıştırılır
// ------------------------------------------------------------------

// uri -> { surum, metin, belge, bakis, yol, k }
// belge: bu dosyanın tek başına ağacı (renklendirme, semboller)
// bakis: dosya bir kitabın bölümüyse kitabın içinden bu dosyaya bakış (uyarılar, tanımlar)
const onbellek = new Map();
const analar = new Map(); // uri -> ana belge yolu ya da null (açılınca ve kaydedilince bulunur)

function belgeyiAl(doc) {
  const anahtar = doc.uri.toString();
  const o = onbellek.get(anahtar);
  if (o && o.surum === doc.version) return o;
  const metin = doc.getText().replace(/\r\n?/g, '\n');
  const yol = doc.uri.scheme === 'file' ? doc.uri.fsPath.replace(/\\/g, '/') : '';
  const belge = M.ayristir(metin, { dosya: yol, dahilOku: yol ? dosyaOku : undefined, parcalar: true });
  if (yol && !analar.has(anahtar)) analar.set(anahtar, anaBelge(yol, dosyaOku));
  const ana = analar.get(anahtar);
  let bakis = belge;
  if (ana) {
    const anaMetin = dosyaOku(ana);
    const kok = anaMetin === null ? null : M.ayristir(anaMetin, { dosya: ana, dahilOku: dosyaOku });
    bakis = (kok && D.baglam(kok, yol, ana, anaMetin)) || belge;
  }
  const yeni = { surum: doc.version, metin, belge, bakis, ana, yol, k: D.konumlar(metin) };
  onbellek.set(anahtar, yeni);
  return yeni;
}

// Dahil edilen dosya editörde açıksa oradaki hali, değilse diskteki hali
function dosyaOku(yol) {
  const acik = vscode.workspace.textDocuments.find((d) => d.uri.scheme === 'file' && d.uri.fsPath.replace(/\\/g, '/').toLowerCase() === yol.toLowerCase());
  if (acik) return acik.getText();
  try { return fs.readFileSync(yol, 'utf8'); } catch (e) { return null; }
}

const konum = (k, yer) => {
  const p = k.yerden(yer);
  return new vscode.Position(p.satir, p.sutun);
};
const aralik = (k, [bas, son]) => new vscode.Range(konum(k, bas), konum(k, son));
const yerBul = (o, pos) => o.k.yere(pos.line, pos.character);

// ------------------------------------------------------------------
// Uyarılar
// ------------------------------------------------------------------

const DERECE = {
  hata: vscode.DiagnosticSeverity.Error,
  uyari: vscode.DiagnosticSeverity.Warning,
  bilgi: vscode.DiagnosticSeverity.Information,
};

function uyarilariGuncelle(koleksiyon, doc) {
  if (doc.languageId !== 'murekkep') return;
  const o = belgeyiAl(doc);
  const tanilar = D.tanilar(o.bakis, { dosya: o.ana || o.yol, dosyaVar: (y) => fs.existsSync(y) }, o.metin).map((u) => {
    const t = new vscode.Diagnostic(aralik(o.k, u.ara), u.mesaj, DERECE[u.derece] || DERECE.uyari);
    t.source = 'mürekkep';
    t.code = u.kod;
    return t;
  });
  koleksiyon.set(doc.uri, tanilar);
}

// ------------------------------------------------------------------
// Önizleme paneli
// ------------------------------------------------------------------

const paneller = new Map(); // uri -> { panel, mod }

function onizlemeHTML(panel, doc, mod) {
  const o = belgeyiAl(doc);
  const dizin = o.yol ? path.dirname(o.yol) : '';
  // Bölüm dosyasında {$ad} değerleri kitabın meta'sından gelir
  const govde = M.html(o.belge, {
    mod,
    matematik,
    meta: o.bakis !== o.belge ? o.bakis.meta : undefined,
    konum: true,
    icBaglanti: (h) => '#not:' + encodeURIComponent(h),
    gorsel: (k, dosya) => {
      if (/^[a-z][a-z0-9+.-]*:/i.test(k) || !dizin) return k;
      const tam = path.resolve(dosya ? path.dirname(dosya) : dizin, k);
      return panel.webview.asWebviewUri(vscode.Uri.file(tam)).toString();
    },
  });
  const ist = M.istatistik(o.belge);
  const dugme = (m, ad) => `<button data-mod="${m}" class="${m === mod ? 'secili' : ''}">${ad}</button>`;
  const sayi = ist.hedef ? `${ist.kelime} / ${ist.hedef} kelime` : `${ist.kelime} kelime`;
  const csp = `default-src 'none'; img-src ${panel.webview.cspSource} https: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline';`;
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<style>${gorunum.tam}
body { padding: 0 1rem 40vh; }
.ust { position: sticky; top: 0; z-index: 1; display: flex; gap: 6px; align-items: center; padding: 8px 0; margin-bottom: 1.5rem; background: var(--kagit); border-bottom: 1px solid var(--cizgi); font: 12px system-ui, sans-serif; color: var(--soluk); }
.ust button { font: inherit; color: var(--murekkep); background: none; border: 1px solid var(--cizgi); border-radius: 4px; padding: 2px 10px; cursor: pointer; }
.ust button.secili { background: var(--murekkep); color: var(--kagit); }
.ust span { margin-left: auto; }
[data-satir] { cursor: text; }
</style></head><body>
<div class="ust">${dugme('temiz', 'Temiz')}${dugme('calisma', 'Çalışma')}<span>${sayi} · çift tıkla: kaynağa git</span></div>
${govde}
<script>
const vs = acquireVsCodeApi();
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-mod]');
  if (b) { vs.postMessage({ tur: 'mod', mod: b.dataset.mod }); return; }
  const a = e.target.closest('a');
  if (a && a.getAttribute('href').startsWith('#not:')) { e.preventDefault(); vs.postMessage({ tur: 'not', hedef: decodeURIComponent(a.getAttribute('href').slice(5)) }); }
});
document.addEventListener('dblclick', (e) => {
  const el = e.target.closest('[data-satir]');
  if (el) vs.postMessage({ tur: 'git', satir: Number(el.dataset.satir) });
});
// Editör kaydıkça önizleme de o satıra kayar
window.addEventListener('message', (e) => {
  if (e.data.tur !== 'kaydir') return;
  const els = [...document.querySelectorAll('[data-satir]')];
  let secilen = null;
  for (const el of els) { if (Number(el.dataset.satir) <= e.data.satir) secilen = el; else break; }
  window.scrollTo({ top: secilen ? secilen.offsetTop - 60 : 0 });
});
const durum = vs.getState();
if (durum && durum.kaydirma) window.scrollTo(0, durum.kaydirma);
window.addEventListener('scroll', () => vs.setState({ kaydirma: window.scrollY }));
</script></body></html>`;
}

function onizlemeyiAc(doc) {
  const anahtar = doc.uri.toString();
  const varolan = paneller.get(anahtar);
  if (varolan) { varolan.panel.reveal(vscode.ViewColumn.Beside, true); return; }
  const kokler = [vscode.Uri.file(KOK)];
  if (doc.uri.scheme === 'file') kokler.push(vscode.Uri.file(path.dirname(doc.uri.fsPath)));
  for (const k of vscode.workspace.workspaceFolders || []) kokler.push(k.uri);
  const panel = vscode.window.createWebviewPanel('murekkep.onizleme', '◉ ' + path.basename(doc.fileName, '.mrk'),
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
    { enableScripts: true, localResourceRoots: kokler, retainContextWhenHidden: true });
  const kayit = { panel, mod: 'temiz', doc };
  paneller.set(anahtar, kayit);
  panel.webview.html = onizlemeHTML(panel, doc, kayit.mod);
  panel.onDidDispose(() => paneller.delete(anahtar));
  panel.webview.onDidReceiveMessage(async (m) => {
    if (m.tur === 'mod') { kayit.mod = m.mod; panel.webview.html = onizlemeHTML(panel, kayit.doc, kayit.mod); }
    else if (m.tur === 'git') {
      const ed = await vscode.window.showTextDocument(kayit.doc, vscode.ViewColumn.One);
      const p = new vscode.Position(Math.max(0, m.satir - 1), 0);
      ed.selection = new vscode.Selection(p, p);
      ed.revealRange(new vscode.Range(p, p), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    } else if (m.tur === 'not' && kayit.doc.uri.scheme === 'file') {
      const dizin = path.dirname(kayit.doc.uri.fsPath);
      const hedef = [m.hedef, m.hedef + '.mrk'].map((a) => path.join(dizin, a)).find((y) => fs.existsSync(y));
      if (hedef) vscode.window.showTextDocument(vscode.Uri.file(hedef), vscode.ViewColumn.One);
      else vscode.window.showInformationMessage(`Mürekkep: "${m.hedef}" bulunamadı`);
    }
  });
}

const onizlemeZamanlayici = new Map();
function onizlemeyiGuncelle(doc) {
  const kayit = paneller.get(doc.uri.toString());
  if (!kayit) return;
  kayit.doc = doc;
  clearTimeout(onizlemeZamanlayici.get(doc.uri.toString()));
  onizlemeZamanlayici.set(doc.uri.toString(), setTimeout(() => {
    kayit.panel.webview.html = onizlemeHTML(kayit.panel, doc, kayit.mod);
  }, 250));
}

// ------------------------------------------------------------------
// Dışa aktarma: mrk.js, VS Code'un kendi Node'uyla çalıştırılır
// ------------------------------------------------------------------

const BICIMLER = { html: ['--ac'], pdf: ['--pdf', '--ac'], epub: ['--epub'], json: ['--json'], hikaye: ['--hikaye'] };

async function disari(bicim) {
  const ed = vscode.window.activeTextEditor;
  if (!ed || ed.document.languageId !== 'murekkep') return;
  if (ed.document.isUntitled) { vscode.window.showInformationMessage('Mürekkep: önce dosyayı kaydet'); return; }
  if (ed.document.isDirty) await ed.document.save();
  const dosya = ed.document.uri.fsPath;
  const surec = spawn(process.execPath, [path.join(KOK, 'mrk.js'), dosya, ...BICIMLER[bicim]], {
    cwd: path.dirname(dosya),
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  });
  let cikti = '';
  surec.stdout.on('data', (p) => (cikti += p));
  surec.stderr.on('data', (p) => (cikti += p));
  surec.on('close', (kod) => {
    const ilk = cikti.trim().split('\n')[0] || 'bitti';
    if (kod === 0) vscode.window.setStatusBarMessage('Mürekkep: ' + ilk, 5000);
    else vscode.window.showWarningMessage('Mürekkep: ' + ilk);
  });
}

// ------------------------------------------------------------------
// Etkinleştirme
// ------------------------------------------------------------------

function activate(baglam) {
  const ekle = (x) => baglam.subscriptions.push(x);
  const koleksiyon = vscode.languages.createDiagnosticCollection('murekkep');
  ekle(koleksiyon);

  // Uyarılar: açılınca hemen, yazarken kısa bir aradan sonra
  const zamanlayicilar = new Map();
  const uyar = (doc, gecikme) => {
    if (doc.languageId !== 'murekkep') return;
    clearTimeout(zamanlayicilar.get(doc.uri.toString()));
    zamanlayicilar.set(doc.uri.toString(), setTimeout(() => uyarilariGuncelle(koleksiyon, doc), gecikme));
  };
  vscode.workspace.textDocuments.forEach((d) => uyar(d, 0));
  ekle(vscode.workspace.onDidOpenTextDocument((d) => uyar(d, 0)));
  ekle(vscode.workspace.onDidChangeTextDocument((e) => {
    if (e.document.languageId !== 'murekkep') return;
    uyar(e.document, 200);
    onizlemeyiGuncelle(e.document);
    // Dahil edilen dosya değiştiyse onu dahil edenler de yeniden bakılsın
    for (const d of vscode.workspace.textDocuments) if (d !== e.document && d.languageId === 'murekkep') { onbellek.delete(d.uri.toString()); uyar(d, 400); }
  }));
  ekle(vscode.workspace.onDidCloseTextDocument((d) => { koleksiyon.delete(d.uri); onbellek.delete(d.uri.toString()); analar.delete(d.uri.toString()); }));
  // Kaydedilen dosya yeni bir dahil satırı eklemiş olabilir: ana belgeler yeniden bulunur
  ekle(vscode.workspace.onDidSaveTextDocument((d) => {
    if (d.languageId !== 'murekkep') return;
    analar.clear();
    onbellek.clear();
    for (const x of vscode.workspace.textDocuments) uyar(x, 0);
  }));

  ekle(vscode.languages.registerDocumentSemanticTokensProvider(DIL, {
    provideDocumentSemanticTokens(doc) {
      const o = belgeyiAl(doc);
      const b = new vscode.SemanticTokensBuilder(legend);
      for (const [bas, son, tur] of D.anlamParcalari(o.belge, o.metin)) {
        const p = o.k.yerden(bas);
        b.push(p.satir, p.sutun, son - bas, tur, 0);
      }
      return b.build();
    },
  }, legend));

  const SEMBOL = { baslik: vscode.SymbolKind.String, sahne: vscode.SymbolKind.Function, kisi: vscode.SymbolKind.Class };
  const sembol = (k, s) => {
    const x = new vscode.DocumentSymbol(s.ad, s.ayrinti || '', SEMBOL[s.tur] || vscode.SymbolKind.Namespace, aralik(k, s.ara), aralik(k, s.secimAra));
    x.children = s.cocuklar.map((c) => sembol(k, c));
    return x;
  };
  ekle(vscode.languages.registerDocumentSymbolProvider(DIL, {
    provideDocumentSymbols(doc) {
      const o = belgeyiAl(doc);
      return D.semboller(o.belge).map((s) => sembol(o.k, s));
    },
  }));

  ekle(vscode.languages.registerDefinitionProvider(DIL, {
    provideDefinition(doc, pos) {
      const o = belgeyiAl(doc);
      const dizin = o.yol ? path.dirname(o.yol) : '';
      const t = D.tanim(o.bakis, o.metin, yerBul(o, pos), {
        dosya: o.yol,
        notuBul: (h) => [h, h + '.mrk'].map((a) => path.join(dizin, a)).find((y) => dizin && fs.existsSync(y)) || null,
      });
      if (!t) return null;
      if (!t.dosya) return new vscode.Location(doc.uri, aralik(o.k, t.ara));
      return new vscode.Location(vscode.Uri.file(t.dosya), new vscode.Position(Math.max(0, (t.satir || 1) - 1), 0));
    },
  }));

  ekle(vscode.languages.registerHoverProvider(DIL, {
    provideHover(doc, pos) {
      const o = belgeyiAl(doc);
      const u = D.ustune(o.bakis, o.metin, yerBul(o, pos));
      return u ? new vscode.Hover(new vscode.MarkdownString(u.metin), aralik(o.k, u.ara)) : null;
    },
  }));

  const TAMAMLAMA = {
    sahne: vscode.CompletionItemKind.Function, bayrak: vscode.CompletionItemKind.Variable, degisken: vscode.CompletionItemKind.Variable,
    kisi: vscode.CompletionItemKind.User, blok: vscode.CompletionItemKind.Keyword, durum: vscode.CompletionItemKind.EnumMember, renk: vscode.CompletionItemKind.Color,
  };
  ekle(vscode.languages.registerCompletionItemProvider(DIL, {
    provideCompletionItems(doc, pos) {
      const o = belgeyiAl(doc);
      const t = D.tamamla(o.bakis, o.metin, yerBul(o, pos));
      if (!t) return null;
      const r = aralik(o.k, [t.bas, t.son]);
      return t.ogeler.map((x) => {
        const oge = new vscode.CompletionItem({ label: x.etiket, description: x.ayrinti }, TAMAMLAMA[x.tur]);
        oge.insertText = x.ekle;
        oge.range = r;
        oge.filterText = x.etiket;
        return oge;
      });
    },
  }, '>', '?', '$', '@', ':', '[', '{'));

  ekle(vscode.languages.registerFoldingRangeProvider(DIL, {
    provideFoldingRanges(doc) {
      const o = belgeyiAl(doc);
      return D.katlama(o.belge, o.metin).map((r) => new vscode.FoldingRange(r.bas, r.son));
    },
  }));

  // Komutlar
  ekle(vscode.commands.registerCommand('murekkep.onizleme', () => {
    const ed = vscode.window.activeTextEditor;
    if (ed && ed.document.languageId === 'murekkep') onizlemeyiAc(ed.document);
  }));
  for (const bicim of Object.keys(BICIMLER)) ekle(vscode.commands.registerCommand('murekkep.disari.' + bicim, () => disari(bicim)));

  // Editör kaydıkça önizleme de kayar
  ekle(vscode.window.onDidChangeTextEditorVisibleRanges((e) => {
    const kayit = paneller.get(e.textEditor.document.uri.toString());
    if (kayit && e.visibleRanges.length) kayit.panel.webview.postMessage({ tur: 'kaydir', satir: e.visibleRanges[0].start.line + 1 });
  }));
}

function deactivate() {}

module.exports = { activate, deactivate };
