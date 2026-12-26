# Editing Markdown, HTML and whiteboards

[Wikigent](../../README.en.md) · [한국어](../ko/editor.md)

## Choose an editor

Use Markdown for structured notes and inline discussions. Use HTML for interactive layouts and scripts. Use the whiteboard for simultaneous drawing. Open an owned page and click **Edit**. Switch to source for precise markup. Use Control/Command + S to save and return to read mode.

## Markdown basics

Milkdown Crepe provides the visual editor. Select text for formatting. Type `/` on an empty line to see available blocks. English command names remain searchable in every language. Korean and Japanese menus show translated labels beside them. On narrow screens use the arrows to reveal the rest of the toolbar.

| Input or action | Result |
| --- | --- |
| `/table` | Insert a 3 × 3 table. Click a cell for row, column and alignment controls. |
| `/bullet`, `/ordered`, `/task` | Change an empty item or add a nested item after text and a space. |
| Tab, Shift + Tab | Indent or outdent a list item. Inside tables Tab moves to another cell. |
| `/indent`, `/outdent` | Change depth using the on-screen menu. |
| `[[` or `/page` | Find a page by title or author. Navigate with arrows, then press Enter. A selected label is preserved. |
| `/link` | Choose an internal page or enter an external URL. |
| `/date`, `/status` | Pick a date, optional time or workflow status. Click an existing chip to edit it. |
| `/image`, `/video`, `/file` | Upload media or add a file card at the insertion point. |
| `/embed` | Turn a supported URL into an embedded player. |
| `/mermaid`, `/drawio` | Edit a text diagram or draw in the embedded draw.io editor. |
| `/code`, `/math` | Insert highlighted code or a KaTeX expression. |
| `/whiteboard` | Link a board by ID. Opening it still requires board access. |
| `/encrypt` | Protect a text block using a separate password. See [encryption limits](guide.md). |

### Lists and tables

Start with a bullet item. Type `Plan /task` and press Enter to add a checklist under Plan. Type `/image` or `/file` in a nested item to insert an attachment there. Use Tab to move an item below its previous sibling, or Shift + Tab to promote it. On a touch screen, enter a space at the end of the item before the indentation command.

Click a table cell to reveal its local tools. Add a row above or below, add a column on either side or change alignment. Enter and Shift + Enter insert line breaks inside the cell. Blank lines serialize using `<br>`. Deleting the header promotes the next row. Use **Delete table** to remove the final row or column. Use Undo immediately if needed.

### Dragging, formatting and embeds

Drop a file at the target caret. Use the block handle to move an existing object. Hover or tap to reveal local controls. Click elsewhere or press Escape to close a source editor. In narrow cells, use the slash menu for supported cell inserts. For whole bundles use **Import** in the library.

For Mermaid, choose **Edit code**, enter the three lines below, then click outside. Change the appearance with **Style** and save. The source preserves the diagram for future edits.

```mermaid
flowchart LR
  A["Draft"] --> B["Review"]
  B --> C["Publish"]
```

For draw.io, create shapes, join them with connectors, then choose the save action to return to the document. Reopen the diagram for edits. Use a math block for an expression such as `E=mc^2`.

For code, open the language picker and search by name or alias such as `js`, `py` or `ts`. Shiki runs in a browser worker. Unknown languages and blocks longer than 100,000 characters use plain text. The highlighting colors are not stored in Markdown.

### Files and players

- Insert an actual image or video using the toolbar. The editor writes a relative reference to the uploaded file. Verify its case-sensitive path under file management. Removing an editor-managed image can move it to unused images so that history and undo can recover it.
- Paste or drop a supported YouTube, Vimeo, Loom, SoundCloud or Spotify URL. Ordinary pages can contact the provider when the player approaches the viewport. Playback requires user action. Encrypted pages require explicitly loading the player. Other URLs become links.
- Open a PDF card to use the built-in viewer, move between pages and zoom. Use the original download if the viewer cannot render the file. Office documents such as DOCX, PPTX and XLSX use attachment cards. Full browser Office editing is outside this viewer.
- In read mode, open **Sources** to attach or replace files. The page’s public link also exposes its attachments. Check the [search and analysis limits](gemini.md) before uploading large or scanned files.

## HTML and JavaScript

Create an HTML page to open Jodit. Edit headings, typography, lists, links, tables and images visually. The editing frame disables scripts. Use source mode for precise HTML, script-heavy pages and custom markup. Visual editors can normalize markup. Test behavior in the normal read preview.

Import [the three-file example](../../examples/interactive) with `index.html` as its entry. Click each language button to see the DOM update. Edit the text in `page.js` and color in `style.css` through file management, then save and reopen. Export a ZIP to check that the relative paths still work. The example needs no external network.

Prefer relative paths. The serving layer adapts common root-relative references for a document subpath. Complex import maps, strict CSP and dynamically constructed absolute URLs can bypass this. Exports contain the original files. Server-side programs, reliance on cookies, service workers, local storage and navigation of the containing window are outside the sandbox contract. Ordinary HTML can make external requests. Only import trusted material and never embed credentials. Encrypted HTML blocks scripts and external access.

## Whiteboards

Create a board, set Team visibility and grant editing rights. Give the second account the board link. Open it in two sessions and draw different shapes. Check that each appears on the other side. Disconnect one session briefly, edit another object and reconnect with the tab open. Wait for synchronization before closing.

The server identifies collaborators by their signed-in accounts. Concurrent changes to the same element resolve to one version. An embedded board references the board ID rather than a frozen snapshot. A reader needs access to the board as well as the containing document. Export a local copy if saving fails.
