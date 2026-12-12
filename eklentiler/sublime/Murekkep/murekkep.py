# Mürekkep eklentisi: Sublime Text ile Mürekkep dil sunucusu (lsp.js) arasındaki köprü.
#
# Bütün dil bilgisi sunucuda (murekkep.js ve dil.js). Burada sadece:
# - .mrk dosyaları açılınca, değişince, kapanınca sunucuya haber verilir
# - Sunucudan gelenler Sublime'da gösterilir: renkler, uyarılar, tamamlama, açıklama, önizleme
# - Komutlar: tanıma git (F12), başlık/sahne listesi, dışa aktarma (mrk.js ile)
#
# Sunucu bir kez başlatılır ve açık kalır (eskiden her duraklamada node yeniden başlıyordu).
# Paket Packages klasörüne bağlantı (junction) olarak kurulu; gerçek yeri repodaki klasör,
# sunucu ve parser oradan üç üst klasörde.

import json
import os
import subprocess
import threading
from urllib.parse import urlparse
from urllib.request import pathname2url, url2pathname

import sublime
import sublime_plugin

PAKET_YERI = os.path.realpath(os.path.dirname(__file__))
KOK = os.path.normpath(os.path.join(PAKET_YERI, '..', '..', '..'))
SUNUCU = os.path.join(KOK, 'lsp.js')
MRK = os.path.join(KOK, 'mrk.js')

DERECE_ADI = {1: 'hata', 2: 'uyari', 3: 'bilgi'}
DERECE_RENGI = {1: 'region.redish', 2: 'region.orangish', 3: 'region.bluish'}


def mrk_mi(view):
    return view is not None and view.is_valid() and view.match_selector(0, 'text.murekkep')


def ayar(view, ad, varsayilan):
    deger = view.settings().get(ad) if view else None
    if deger is None:
        deger = sublime.load_settings('Murekkep.sublime-settings').get(ad, varsayilan)
    return deger


def gizli_pencere():
    # Windows'ta node çalışırken siyah konsol penceresi açılmasın
    if os.name != 'nt':
        return {}
    bilgi = subprocess.STARTUPINFO()
    bilgi.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    return {'startupinfo': bilgi, 'creationflags': 0x08000000}


# ------------------------------------------------------------------
# Konumlar: protokol satır/sütunu UTF-16 sayar, Sublime karakter sayar
# ------------------------------------------------------------------

def nokta(view, satir, sutun):
    try:
        return view.text_point_utf16(satir, sutun, clamp_column=True)
    except (AttributeError, TypeError):
        return view.text_point(satir, sutun)


def satir_sutun(view, yer):
    try:
        return view.rowcol_utf16(yer)
    except AttributeError:
        return view.rowcol(yer)


def bolge(view, aralik):
    a, b = aralik['start'], aralik['end']
    return sublime.Region(nokta(view, a['line'], a['character']), nokta(view, b['line'], b['character']))


def gorunum_uri(view):
    yol = view.file_name()
    if not yol:
        return 'untitled:{}'.format(view.id())
    return 'file:' + pathname2url(yol)


def uri_yol(uri):
    if not uri.startswith('file:'):
        return None
    return url2pathname(urlparse(uri).path)


# ------------------------------------------------------------------
# Sunucu
# ------------------------------------------------------------------

class Sunucu:
    def __init__(self):
        self.surec = None
        self.sira = 0
        self.bekleyen = {}
        self.kilit = threading.Lock()
        self.turler = []
        self.hata = None

    def calisiyor(self):
        return self.surec is not None and self.surec.poll() is None

    def baslat(self, view):
        if self.calisiyor():
            return True
        node = ayar(view, 'murekkep_node', 'node')
        try:
            self.surec = subprocess.Popen(
                [node, SUNUCU, '--stdio'],
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                **gizli_pencere()
            )
        except (FileNotFoundError, OSError) as e:
            self.hata = 'node bulunamadı ({}). Node.js kurulu mu? Ayarlardan "murekkep_node" ile yolunu verebilirsin.'.format(e)
            sublime.status_message('Mürekkep: ' + self.hata)
            return False
        self.hata = None
        surec = self.surec
        threading.Thread(target=self.oku, args=(surec,), daemon=True).start()
        threading.Thread(target=self.hatalari_oku, args=(surec,), daemon=True).start()

        def hazir(sonuc, hata):
            if sonuc:
                legend = sonuc['capabilities']['semanticTokensProvider']['legend']
                self.turler = legend['tokenTypes']
            self.bildir('initialized', {})
            # Sunucu yeniden başladıysa açık belgeleri tekrar tanıt
            for vid in list(belgeler):
                v = sublime.View(vid)
                belgeler.pop(vid, None)
                if mrk_mi(v):
                    belgeyi_ac(v)

        self.istek('initialize', {'processId': os.getpid(), 'rootUri': None, 'capabilities': {}}, hazir)
        return True

    def durdur(self):
        if self.calisiyor():
            try:
                self.surec.stdin.close()
                self.surec.terminate()
            except Exception:
                pass
        self.surec = None

    def gonder(self, mesaj):
        if not self.calisiyor():
            return False
        mesaj['jsonrpc'] = '2.0'
        veri = json.dumps(mesaj, ensure_ascii=False).encode('utf-8')
        try:
            with self.kilit:
                self.surec.stdin.write('Content-Length: {}\r\n\r\n'.format(len(veri)).encode('ascii') + veri)
                self.surec.stdin.flush()
            return True
        except (BrokenPipeError, OSError):
            return False

    def istek(self, yontem, parametreler, geri=None):
        self.sira += 1
        if geri:
            self.bekleyen[self.sira] = geri
        self.gonder({'id': self.sira, 'method': yontem, 'params': parametreler})

    def bildir(self, yontem, parametreler):
        self.gonder({'method': yontem, 'params': parametreler})

    def oku(self, surec):
        f = surec.stdout
        while True:
            uzunluk = None
            while True:
                satir = f.readline()
                if not satir:
                    return
                satir = satir.strip()
                if not satir:
                    break
                if satir.lower().startswith(b'content-length:'):
                    uzunluk = int(satir.split(b':')[1])
            if uzunluk is None:
                continue
            try:
                mesaj = json.loads(f.read(uzunluk).decode('utf-8'))
            except ValueError:
                continue
            sublime.set_timeout(lambda m=mesaj: self.isle(m), 0)

    def hatalari_oku(self, surec):
        for satir in surec.stderr:
            print('Mürekkep sunucusu:', satir.decode('utf-8', 'replace').rstrip())

    def isle(self, m):
        if 'id' in m and ('result' in m or 'error' in m):
            geri = self.bekleyen.pop(m['id'], None)
            if m.get('error'):
                print('Mürekkep sunucusu hata verdi:', m['error'].get('message'))
            if geri:
                geri(m.get('result'), m.get('error'))
        elif m.get('method') == 'textDocument/publishDiagnostics':
            tanilari_goster(m['params'])


sunucu = Sunucu()

# görünüm kimliği -> { uri, surum, sira, gonderilen (change_count), tanilar }
belgeler = {}


def belgeyi_ac(view):
    if view.id() in belgeler or not sunucu.baslat(view):
        return
    kayit = {'uri': gorunum_uri(view), 'surum': 1, 'sira': 0, 'gonderilen': view.change_count(), 'tanilar': []}
    belgeler[view.id()] = kayit
    sunucu.bildir('textDocument/didOpen', {'textDocument': {
        'uri': kayit['uri'], 'languageId': 'murekkep', 'version': 1,
        'text': view.substr(sublime.Region(0, view.size())),
    }})
    renkleri_iste(view)


def belgeyi_kapat(view_id):
    kayit = belgeler.pop(view_id, None)
    if kayit:
        sunucu.bildir('textDocument/didClose', {'textDocument': {'uri': kayit['uri']}})


def degisikligi_gonder(view):
    kayit = belgeler.get(view.id())
    if not kayit or kayit['gonderilen'] == view.change_count():
        return
    kayit['surum'] += 1
    kayit['gonderilen'] = view.change_count()
    sunucu.bildir('textDocument/didChange', {
        'textDocument': {'uri': kayit['uri'], 'version': kayit['surum']},
        'contentChanges': [{'text': view.substr(sublime.Region(0, view.size()))}],
    })


def degisti(view, gecikme=120):
    # Hızlı yazarken her tuşta değil, yazma durunca bir kez gönder
    kayit = belgeler.get(view.id())
    if not kayit:
        return
    kayit['sira'] += 1
    sira = kayit['sira']

    def gonder():
        if belgeler.get(view.id()) is kayit and kayit['sira'] == sira and view.is_valid():
            guncel(view)
            renkleri_iste(view)
            onizlemeyi_guncelle(view)

    sublime.set_timeout(gonder, gecikme)


def guncel(view):
    """Bir istekten önce: bekleyen değişiklik varsa hemen gönder.
    Sunucu kapanmışsa (çöktüyse) yeniden başlatılır ve belge yeniden tanıtılır."""
    if not sunucu.calisiyor():
        belgeler.clear()
    if view.id() not in belgeler:
        belgeyi_ac(view)
    degisikligi_gonder(view)
    return belgeler.get(view.id())


def belge_param(view):
    kayit = belgeler.get(view.id())
    return {'uri': kayit['uri']} if kayit else None


def konum_param(view, yer):
    satir, sutun = satir_sutun(view, yer)
    return {'textDocument': belge_param(view), 'position': {'line': satir, 'character': sutun}}


def uri_gorunum(uri):
    for vid, kayit in belgeler.items():
        if kayit['uri'] == uri:
            v = sublime.View(vid)
            if v.is_valid():
                return v
    return None


# ------------------------------------------------------------------
# Renkler: parser'ın parçaları bölge olarak çizilir (renk şemasında murekkep.<tür> kuralları)
# ------------------------------------------------------------------

BOLGE_BAYRAGI = sublime.DRAW_NO_OUTLINE | getattr(sublime, 'NO_UNDO', 0)


def renkleri_iste(view):
    kayit = belgeler.get(view.id())
    if not kayit:
        return
    istenen = view.change_count()
    sunucu.istek('textDocument/semanticTokens/full', {'textDocument': belge_param(view)},
                 lambda sonuc, hata: renkleri_uygula(view, sonuc, istenen))


def renkleri_uygula(view, sonuc, istenen):
    # Bu arada yazıldıysa bu parçalar eski metne ait; yenisi zaten istendi
    if not sonuc or not view.is_valid() or view.change_count() != istenen:
        return
    # Renk şemasında Mürekkep kuralları yoksa (başka bir şema seçilmişse) bölgeler metni
    # kutu içine alırdı; o zaman satır içi renkler çizilmez, sadece syntax'ın renkleri kalır
    if 'source_line' not in view.style_for_scope('murekkep.isaret'):
        return
    veri = sonuc.get('data', [])
    gruplar = {}
    satir = sutun = 0
    for i in range(0, len(veri), 5):
        ds, dc, uzunluk, tur = veri[i], veri[i + 1], veri[i + 2], veri[i + 3]
        if ds:
            satir += ds
            sutun = dc
        else:
            sutun += dc
        gruplar.setdefault(tur, []).append(sublime.Region(nokta(view, satir, sutun), nokta(view, satir, sutun + uzunluk)))
    for no, ad in enumerate(sunucu.turler):
        anahtar = 'murekkep.p.' + ad
        if no in gruplar:
            view.add_regions(anahtar, gruplar[no], 'murekkep.' + ad, '', BOLGE_BAYRAGI)
        else:
            view.erase_regions(anahtar)


# ------------------------------------------------------------------
# Uyarılar: dalgalı çizgi, kenarda nokta, imleç o satırdayken durum çubuğunda mesaj
# ------------------------------------------------------------------

def tanilari_goster(params):
    view = uri_gorunum(params['uri'])
    if not view:
        return
    kayit = belgeler[view.id()]
    gruplar = {1: [], 2: [], 3: []}
    kayit['tanilar'] = []
    for t in params['diagnostics']:
        b = bolge(view, t['range'])
        if b.empty():
            b = view.line(b.a)
        derece = t.get('severity', 2)
        gruplar.setdefault(derece, []).append(b)
        kayit['tanilar'].append((b, t['message'], derece))
    bayrak = sublime.DRAW_SQUIGGLY_UNDERLINE | sublime.DRAW_NO_FILL | sublime.DRAW_NO_OUTLINE | getattr(sublime, 'NO_UNDO', 0)
    for derece, bolgeler in gruplar.items():
        anahtar = 'murekkep.t.' + DERECE_ADI.get(derece, 'uyari')
        if bolgeler:
            ikon = 'dot' if derece in (1, 2) else 'circle'
            view.add_regions(anahtar, bolgeler, DERECE_RENGI.get(derece, 'region.orangish'), ikon, bayrak)
        else:
            view.erase_regions(anahtar)
    durumu_guncelle(view)


def durumu_guncelle(view):
    kayit = belgeler.get(view.id())
    if not kayit or not len(view.sel()):
        return
    satir = view.rowcol(view.sel()[0].b)[0]
    for b, mesaj, derece in kayit['tanilar']:
        if view.rowcol(b.a)[0] <= satir <= view.rowcol(b.b)[0]:
            view.set_status('murekkep', 'Mürekkep: ' + mesaj)
            return
    view.erase_status('murekkep')


# ------------------------------------------------------------------
# Önizleme: Sublime'ın HTML sekmesinde, sunucunun çizdiği kısıtlı HTML
# ------------------------------------------------------------------

# kaynak görünüm kimliği -> { sheet, mod, kapatildi }
onizlemeler = {}
# Bölmeyi biz ikiye ayırdıysak, iş bitince geri toplamak için
duzeni_biz_actik = set()


def sheet_acik(sheet):
    return sheet is not None and sheet.window() is not None


def onizleme_adi(view):
    ad = os.path.basename(view.file_name()) if view.file_name() else (view.name() or 'adsız')
    return '◉ ' + os.path.splitext(ad)[0]


def onizlemeyi_ac(view):
    window = view.window()
    if window is None:
        return False
    kayit = onizlemeler.get(view.id())
    if kayit and sheet_acik(kayit['sheet']):
        return True
    # Önizleme, yazının olduğu bölmenin yanındaki bölmeye gider; tek bölme varsa ikiye ayır
    if window.num_groups() == 1:
        window.set_layout({'cols': [0.0, 0.5, 1.0], 'rows': [0.0, 1.0], 'cells': [[0, 0, 1, 1], [1, 0, 2, 1]]})
        duzeni_biz_actik.add(window.id())
    grup, _ = window.get_view_index(view)
    sheet = window.new_html_sheet(onizleme_adi(view), '<p>…</p>', group=(grup + 1) % window.num_groups())
    mod = kayit['mod'] if kayit else ayar(view, 'murekkep_onizleme_mod', 'temiz')
    onizlemeler[view.id()] = {'sheet': sheet, 'mod': mod, 'kapatildi': False}
    window.focus_view(view)
    onizlemeyi_guncelle(view)
    return True


def onizlemeyi_kapat(view_id):
    kayit = onizlemeler.pop(view_id, None)
    if not kayit or not sheet_acik(kayit['sheet']):
        return
    sheet = kayit['sheet']
    window = sheet.window()
    try:
        sheet.close()
    except AttributeError:
        window.focus_sheet(sheet)
        window.run_command('close_file')
    sublime.set_timeout(lambda: duzeni_topla(window), 50)


def duzeni_topla(window):
    # Bölmeyi biz açtıysak ve sağ taraf boş kaldıysa tek bölmeye dön
    if window is None or window.id() not in duzeni_biz_actik or window.num_groups() != 2:
        return
    if not window.sheets_in_group(1):
        window.set_layout({'cols': [0.0, 1.0], 'rows': [0.0, 1.0], 'cells': [[0, 0, 1, 1]]})
        duzeni_biz_actik.discard(window.id())


def onizlemeyi_guncelle(view):
    kayit = onizlemeler.get(view.id())
    if not kayit:
        return
    if not sheet_acik(kayit['sheet']):
        # Önizleme sekmesini kullanıcı kapattı: bu dosya için bir daha kendiliğinden açma
        kayit['kapatildi'] = True
        return
    if not guncel(view):
        mesaj = (sunucu.hata or 'sunucu başlatılamadı').replace('&', '&amp;').replace('<', '&lt;')
        kayit['sheet'].set_contents('<p style="color: var(--redish)">Önizleme çizilemedi</p><p>{}</p>'.format(mesaj))
        return

    def ciz(sonuc, hata):
        if not sheet_acik(kayit['sheet']):
            return
        if sonuc and sonuc.get('html'):
            kayit['sheet'].set_contents(sonuc['html'])
        elif hata:
            mesaj = hata.get('message', '').replace('&', '&amp;').replace('<', '&lt;').replace('\n', '<br>')
            kayit['sheet'].set_contents('<p style="color: var(--redish)">Önizleme çizilemedi</p><p>{}</p>'.format(mesaj))

    sunucu.istek('murekkep/onizleme', {
        'textDocument': belge_param(view),
        'mod': kayit['mod'],
        'baglanti': {'komut': 'murekkep_eylem', 'gorunum': view.id()},
    }, ciz)


# ------------------------------------------------------------------
# Gitme yardımcıları
# ------------------------------------------------------------------

def yere_git(view, yer):
    window = view.window()
    if window:
        window.focus_view(view)
    view.sel().clear()
    view.sel().add(sublime.Region(yer))
    view.show_at_center(yer)


def konuma_git(window, konum):
    """Sunucunun verdiği { uri, range } konumuna gider."""
    hedef = uri_gorunum(konum['uri'])
    bas = konum['range']['start']
    if hedef:
        yere_git(hedef, nokta(hedef, bas['line'], bas['character']))
        return
    yol = uri_yol(konum['uri'])
    if yol:
        window.open_file('{}:{}:{}'.format(yol, bas['line'] + 1, bas['character'] + 1), sublime.ENCODED_POSITION)


def markdown_minihtml(metin):
    """Sunucunun açıklamalarındaki küçük Markdown'ı (kalın, italik, satır sonu) HTML'e çevirir."""
    import re
    metin = metin.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
    metin = re.sub(r'\*\*(.+?)\*\*', r'<b>\1</b>', metin)
    metin = re.sub(r'\*(.+?)\*', r'<i>\1</i>', metin)
    return metin.replace('  \n', '<br>').replace('\n\n', '<br><br>').replace('\n', ' ')


# ------------------------------------------------------------------
# Olaylar
# ------------------------------------------------------------------

class MurekkepDinleyici(sublime_plugin.EventListener):
    def on_activated(self, view):
        if not mrk_mi(view):
            return
        belgeyi_ac(view)
        if not ayar(view, 'murekkep_onizleme_otomatik', True):
            return
        kayit = onizlemeler.get(view.id())
        if kayit and (kayit['kapatildi'] or sheet_acik(kayit['sheet'])):
            return
        sublime.set_timeout(lambda: onizlemeyi_ac(view), 0)

    def on_load(self, view):
        if mrk_mi(view):
            belgeyi_ac(view)

    def on_modified(self, view):
        if view.id() in belgeler:
            degisti(view)

    def on_selection_modified_async(self, view):
        if view.id() in belgeler:
            durumu_guncelle(view)

    def on_post_save(self, view):
        kayit = belgeler.get(view.id())
        if not kayit:
            if mrk_mi(view):
                belgeyi_ac(view)
            return
        # Adsız belge kaydedildiyse ya da adı değiştiyse sunucuya yeni adıyla tanıt
        if kayit['uri'] != gorunum_uri(view):
            belgeyi_kapat(view.id())
            belgeyi_ac(view)
        else:
            degisikligi_gonder(view)
            sunucu.bildir('textDocument/didSave', {'textDocument': belge_param(view)})
        onizlemeyi_guncelle(view)

    def on_pre_close(self, view):
        vid = view.id()
        if vid in belgeler:
            belgeyi_kapat(vid)
        if vid in onizlemeler:
            sublime.set_timeout(lambda: onizlemeyi_kapat(vid), 0)

    def on_hover(self, view, yer, bolge_turu):
        if bolge_turu != sublime.HOVER_TEXT or view.id() not in belgeler:
            return
        kayit = guncel(view)
        uyari = [m for b, m, d in kayit['tanilar'] if b.contains(yer)]

        def goster(sonuc, hata):
            parcalar = []
            if uyari:
                parcalar.append('<span style="color: var(--redish)">{}</span>'.format(markdown_minihtml(uyari[0])))
            if sonuc and sonuc.get('contents'):
                parcalar.append(markdown_minihtml(sonuc['contents'].get('value', '')))
            if parcalar:
                view.show_popup('<body style="padding: 6px 10px">{}</body>'.format('<br><br>'.join(parcalar)),
                                sublime.HIDE_ON_MOUSE_MOVE_AWAY, yer, 600, 400)

        sunucu.istek('textDocument/hover', konum_param(view, yer), goster)

    def on_query_completions(self, view, onek, yerler):
        if view.id() not in belgeler:
            return None
        guncel(view)
        liste = sublime.CompletionList()
        TUR = {3: sublime.KIND_FUNCTION, 6: sublime.KIND_VARIABLE, 18: sublime.KIND_TYPE, 14: sublime.KIND_KEYWORD}

        def doldur(sonuc, hata):
            ogeler = (sonuc or {}).get('items', [])
            liste.set_completions([
                sublime.CompletionItem(
                    o['label'],
                    annotation=o.get('detail', ''),
                    completion=o['textEdit']['newText'] if o.get('textEdit') else o['label'],
                    kind=TUR.get(o.get('kind'), sublime.KIND_AMBIGUOUS),
                ) for o in ogeler
            ], sublime.INHIBIT_WORD_COMPLETIONS if ogeler else 0)

        sunucu.istek('textDocument/completion', konum_param(view, yerler[0]), doldur)
        return liste


def plugin_unloaded():
    sunucu.durdur()


# ------------------------------------------------------------------
# Komutlar (komut paleti, sağ tık menüsü, kısayollar)
# ------------------------------------------------------------------

class MurekkepTanimCommand(sublime_plugin.TextCommand):
    """İmlecin üstündekinin tanımına gider: sahne, bayrak, değişken, karakter, dosya (F12)."""

    def run(self, edit):
        view = self.view
        if not guncel(view):
            return

        def git(sonuc, hata):
            if not sonuc:
                sublime.status_message('Mürekkep: burada gidilecek bir tanım yok')
                return
            konuma_git(view.window(), sonuc[0] if isinstance(sonuc, list) else sonuc)

        sunucu.istek('textDocument/definition', konum_param(view, view.sel()[0].b), git)

    def is_visible(self):
        return mrk_mi(self.view)


class MurekkepSembollerCommand(sublime_plugin.TextCommand):
    """Bölümler, sahneler ve karakterler arasında atlama listesi."""

    def run(self, edit):
        view = self.view
        if not guncel(view):
            return

        def goster(sonuc, hata):
            duz = []

            def ekle(sembol, derinlik):
                isaret = {12: 'sahne', 5: 'karakter'}.get(sembol['kind'], '')
                duz.append((('    ' * derinlik) + sembol['name'], isaret or sembol.get('detail', ''), sembol['selectionRange']))
                for c in sembol.get('children', []):
                    ekle(c, derinlik + 1)

            for s in sonuc or []:
                ekle(s, 0)
            if not duz:
                sublime.status_message('Mürekkep: belgede başlık ya da sahne yok')
                return
            ogeler = [sublime.QuickPanelItem(ad, annotation=ayrinti) for ad, ayrinti, _ in duz]
            view.window().show_quick_panel(
                ogeler,
                lambda i: i >= 0 and yere_git(view, bolge(view, duz[i][2]).a),
                on_highlight=lambda i: view.show_at_center(bolge(view, duz[i][2]).a),
            )

        sunucu.istek('textDocument/documentSymbol', {'textDocument': belge_param(view)}, goster)

    def is_visible(self):
        return mrk_mi(self.view)


class MurekkepUyarilarCommand(sublime_plugin.TextCommand):
    """Belgedeki uyarıların listesi; seçince oraya gider."""

    def run(self, edit):
        view = self.view
        kayit = guncel(view)
        if not kayit or not kayit['tanilar']:
            sublime.status_message('Mürekkep: uyarı yok')
            return
        tanilar = sorted(kayit['tanilar'], key=lambda t: t[0].a)
        ogeler = [sublime.QuickPanelItem(m, annotation='satır {}'.format(view.rowcol(b.a)[0] + 1)) for b, m, d in tanilar]
        view.window().show_quick_panel(ogeler, lambda i: i >= 0 and yere_git(view, tanilar[i][0].a))

    def is_visible(self):
        return mrk_mi(self.view)


class MurekkepIstatistikCommand(sublime_plugin.TextCommand):
    """Kelime sayısı, son tarih, açık işler ve bölümler: alttaki panelde."""

    def run(self, edit):
        view = self.view
        if not guncel(view):
            return

        def goster(ist, hata):
            if not ist:
                return
            satirlar = []
            yuzde = ' / {} (%{})'.format(ist['hedef'], round(ist['kelime'] * 100 / ist['hedef'])) if ist.get('hedef') else ''
            satirlar.append('Kelime:      {}{}'.format(ist['kelime'], yuzde))
            if ist.get('kalanGun') is not None:
                gunluk = ', günde ~{} kelime'.format(ist['gunluk']) if ist.get('gunluk') else ''
                kalan = '{} gün kaldı'.format(ist['kalanGun']) if ist['kalanGun'] > 0 else 'geçti'
                satirlar.append('Son tarih:   {} ({}{})'.format(ist['son'], kalan, gunluk))
            for ad, anahtar in (('Açık soru', 'sorular'), ('Boşluk', 'bosluklar'), ('Kenar notu', 'notlar'),
                                ('Alternatif', 'alternatifler'), ('Çizik', 'cizikler'), ('Çekmece', 'cekmeceler')):
                satirlar.append('{:<13}{}'.format(ad + ':', ist[anahtar]))
            if ist['bolumler']:
                satirlar.append('')
            for b in ist['bolumler']:
                durum = ' [{}]'.format(b['durum']) if b.get('durum') else ''
                satirlar.append('{}= {}{}  ({})'.format('  ' * (b['seviye'] - 1), b['metin'], durum, b['kelime']))
            panel = view.window().create_output_panel('murekkep')
            panel.run_command('append', {'characters': '\n'.join(satirlar)})
            view.window().run_command('show_panel', {'panel': 'output.murekkep'})

        sunucu.istek('murekkep/istatistik', {'textDocument': belge_param(view)}, goster)

    def is_visible(self):
        return mrk_mi(self.view)


class MurekkepOnizlemeCommand(sublime_plugin.TextCommand):
    """Önizlemeyi açar ya da kapatır."""

    def run(self, edit):
        kayit = onizlemeler.get(self.view.id())
        if kayit and sheet_acik(kayit['sheet']):
            onizlemeyi_kapat(self.view.id())
            # Elle kapatıldı: bu dosyada kendiliğinden yeniden açılmasın
            onizlemeler[self.view.id()] = {'sheet': None, 'mod': kayit['mod'], 'kapatildi': True}
        else:
            onizlemeyi_ac(self.view)

    def is_visible(self):
        return mrk_mi(self.view)


class MurekkepModCommand(sublime_plugin.TextCommand):
    """Önizlemede temiz okuma ile çalışma modu arasında geçer."""

    def run(self, edit):
        kayit = onizlemeler.get(self.view.id())
        if not kayit or not sheet_acik(kayit['sheet']):
            if not onizlemeyi_ac(self.view):
                return
            kayit = onizlemeler[self.view.id()]
        kayit['mod'] = 'calisma' if kayit['mod'] == 'temiz' else 'temiz'
        onizlemeyi_guncelle(self.view)

    def is_visible(self):
        return mrk_mi(self.view)


class MurekkepSunucuyuYenidenBaslatCommand(sublime_plugin.WindowCommand):
    """Dil sunucusunu kapatıp yeniden başlatır (murekkep.js ya da lsp.js değiştiyse)."""

    def run(self):
        sunucu.durdur()
        view = self.window.active_view()
        if view and mrk_mi(view):
            for vid in list(belgeler):
                belgeler.pop(vid, None)
            belgeyi_ac(view)
            sublime.status_message('Mürekkep: sunucu yeniden başlatıldı')


# Dışa aktarma: mrk.js çalıştırılır. bicim: html, calisma, pdf, epub, json, hikaye
BICIMLER = {
    'html': ['--ac'], 'calisma': ['--calisma', '--ac'], 'pdf': ['--pdf', '--ac'],
    'epub': ['--epub'], 'json': ['--json'], 'hikaye': ['--hikaye'],
}


class MurekkepDisariCommand(sublime_plugin.WindowCommand):
    """Belgeyi HTML, PDF, EPUB ya da JSON olarak dosyanın yanına yazar (Ctrl+B)."""

    def run(self, bicim='html', **_):
        view = self.window.active_view()
        if not view or not view.file_name():
            sublime.status_message('Mürekkep: önce dosyayı kaydet')
            return
        if view.is_dirty():
            view.run_command('save')
        komut = [ayar(view, 'murekkep_node', 'node'), MRK, view.file_name()] + BICIMLER.get(bicim, [])

        def calistir():
            try:
                sonuc = subprocess.run(komut, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=90,
                                       cwd=os.path.dirname(view.file_name()), **gizli_pencere())
                cikti = (sonuc.stderr or sonuc.stdout).decode('utf-8', 'replace').strip().splitlines()
                sublime.status_message('Mürekkep: ' + (cikti[0] if cikti else 'bitti'))
            except FileNotFoundError:
                sublime.status_message('Mürekkep: node bulunamadı')

        sublime.set_timeout_async(calistir, 0)

    def is_visible(self, bicim=None, **_):
        return mrk_mi(self.window.active_view())


class MurekkepEylemCommand(sublime_plugin.WindowCommand):
    """Önizlemedeki bağlantılar bunu çağırır."""

    def run(self, gorunum, eylem, mod=None, satir=None, hedef=None):
        view = sublime.View(gorunum)
        if not view.is_valid():
            return
        if eylem == 'mod':
            kayit = onizlemeler.get(gorunum)
            if kayit:
                kayit['mod'] = mod
                onizlemeyi_guncelle(view)
        elif eylem == 'tarayici':
            kayit = onizlemeler.get(gorunum)
            self.window.run_command('murekkep_disari', {'bicim': 'calisma' if kayit and kayit['mod'] == 'calisma' else 'html'})
        elif eylem == 'git' and satir:
            yere_git(view, view.text_point(max(0, satir - 1), 0))
        elif eylem == 'not' and hedef:
            # [[not]] bağlantısı: aynı klasörde hedef.mrk ya da hedef
            if not view.file_name():
                return
            klasor = os.path.dirname(view.file_name())
            for aday in (hedef, hedef + '.mrk'):
                yol = os.path.join(klasor, aday)
                if os.path.isfile(yol):
                    self.window.open_file(yol)
                    return
            sublime.status_message('Mürekkep: "{}" bulunamadı'.format(hedef))
