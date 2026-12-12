# Mürekkep

Mürekkep (Turkish for "ink") is a markup language written in plain text. It does what Markdown does with its own rules. It also knows something Markdown does not: text that is still being written. Alternatives, margin notes, gaps to fill in later and deleted but kept sentences are part of the document.

```
= Liman Gecesi [taslak]

Ece limana indiğinde saat çoktan ?? geçmişti.^[Saati sonra netleştir.]
Liman {sessizdi | ölü gibiydi | uyuyordu}. Rıhtımda tek bir fener yanıyordu.  >> fener sonra önemli olacak
~~Hava çok soğuktu.~~ Rüzgâr denizden /tuz ve pas/ kokusu getiriyordu.
```

Try the editor in your browser: [ehtisam.github.io/murekkep/editor.html](https://ehtisam.github.io/murekkep/editor.html)

## Two modes

- **Clean reading:** The document looks like a finished text. Margin notes, questions, struck lines, the drawer and summaries are hidden, and the first of each set of alternatives is shown.
- **Working:** Everything is visible. Notes sit in the margin, struck lines are crossed out and alternatives can be switched.

Unfilled gaps (`??`) show in both modes, because hiding something that is missing would be misleading.

## Features

- **Writing process:** Alternatives (`{a | b | c}`), notes (`>>` and `^[...]`), questions (`>?`), gaps (`??`), struck lines (`~~...~~`), a drawer for cut text, chapter summaries, word targets and deadlines
- **Chapter status:** A heading can end with `[taslak]` (draft), `[gözden geçir]` (review) or `[bitti]` (done), and the tools mark the chapter accordingly
- **Variables:** Defined in a `::meta` block and used in the text as `{$name}`
- **Blocks:** Code, tables, notes, warnings, hidden text, scenes, characters, timelines, columns and math (KaTeX)
- **Interactive fiction:** Scenes, choices and flags for branching stories. The rules are part of the spec, so the editor and a game engine play a story the same way.
- **Books in several files:** Chapters can live in their own files and be pulled in with `![[chapter.mrk]]`. A chapter opened on its own is still checked as part of its book.
- **Warnings, not errors:** An unclosed block, a choice that leads nowhere or an unknown color never breaks the document. The tools point it out.
- **Data:** Every document can be converted to JSON, and stories to a flat scene list for game engines

The full rules and the JSON format are in [SPEC.mrk](SPEC.mrk), which describes Mürekkep in Mürekkep and doubles as a test document. A short guide is in [rehber.html](rehber.html). [ornek/Liman Gecesi.mrk](ornek/Liman%20Gecesi.mrk) uses every feature, and [ornek/kitap](ornek/kitap) is a small book split into chapter files with a playable story. The syntax keywords and the documentation are in Turkish.

## How it is built

All of the language lives in one file, [murekkep.js](murekkep.js). It parses a document into a tree where every node knows where it came from in the source, and the same pass collects the warnings and the highlighting spans. The editors never keep their own copy of the rules, so the colors you see are exactly what the parser decided. There are no dependencies apart from KaTeX, and the same code runs in the browser, Node, Obsidian and VS Code.

## Tools

| | |
|---|---|
| [editor.html](editor.html) | A browser editor: live preview in both modes, a board for reordering chapters, story playback, a panel listing open questions and gaps, find and replace, per-file drafts kept in the browser |
| [mrk.js](mrk.js) | Command line: HTML, PDF, EPUB, JSON and story output, checks, statistics, watch mode |
| [lsp.js](lsp.js) | A language server for any editor that speaks LSP |
| [eklentiler/sublime](eklentiler/sublime) | Sublime Text: highlighting, warnings, go to definition, completion, preview, export |
| [eklentiler/vscode](eklentiler/vscode) | VS Code: the same features and a preview panel |
| [eklentiler/obsidian](eklentiler/obsidian) | Obsidian: opens `.mrk` files and renders `mrk` blocks inside notes |

```
node mrk.js document.mrk               document.html (clean reading)
node mrk.js document.mrk --calisma     document.html (working mode)
node mrk.js document.mrk --pdf         document.pdf (needs Edge or Chrome)
node mrk.js document.mrk --epub        document.epub
node mrk.js document.mrk --hikaye      document.hikaye.json (scenes for a game engine)
node mrk.js document.mrk --kontrol     warnings as file:line:column
node mrk.js document.mrk --istatistik  word count, chapters, open questions
node mrk.js --yardim                   everything else
```

Install the VS Code extension with `node eklentiler/vscode/kur.js` and build the Obsidian plugin with `node eklentiler/obsidian/derle.js`. Run the tests with `node test.js`.

Math is rendered with [KaTeX](https://katex.org) (MIT license, in `kutuphane/katex`).

## License

[MIT](LICENSE)
