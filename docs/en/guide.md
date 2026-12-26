# Accounts, documents and collaboration

[Wikigent](../../README.en.md) · [한국어](../ko/guide.md)

## Create a first page

1. Open your server, choose English on the sign-in screen and sign in. The language selector in the sidebar changes this browser’s interface. Filenames, titles, display names and user content stay intact.
2. Select **New page**, enter a title and choose Markdown, HTML or Whiteboard. Choose **Private** for a personal draft. Markdown suits notes and procedures, HTML can run interactive static sites and a board is a shared drawing surface.
3. Type a sentence, save and add `#starter`. Mark the page as a favorite. Find it under **Favorites**, then try **Search → Tags**.
4. Open **Full screen** to expand the document and use the same control to return. See [Editing](editor.md) for practical examples.

## Manage identities and navigation

- Administrators add people from the account menu. There is no public signup. IDs use 1–32 ASCII letters, digits, hyphens or underscores. A single display name identifies each person across all languages. Use the stable ID in mentions.
- Open **All pages**, **My pages**, **Private**, **Favorites** or a type filter. The sidebar opens one section at a time. Use the chevrons on individual pages to reveal children. A child with an inaccessible parent can appear at the top level.
- Choose a parent when creating a page or move an owned page in the tree. The tree represents page relationships. The files belonging to an HTML bundle are managed inside the page. Moving a page does not rename those files.
- The owner edits Markdown and HTML. Team members can read accessible pages and participate in available Markdown discussions. Whiteboard editing has its own access settings. A page’s parent does not grant access to it.

## Import, edit and recover a draft

Drop a folder, files or ZIP into the library or select **Import**. Choose the correct start file, for example `guide/index.md` or `index.html`. Use folder selection or ZIP if the browser does not support dropping folders. Hidden files and `node_modules` are skipped. Keep the upload within 3,000 files and 128 MiB per page. Large archives are processed in browser memory.

Use **Files & export** to download a file or ZIP. While editing, add, replace or remove files and edit text such as CSS and JS. The start file must remain available. Review every attachment before sharing a page.

Autosave runs while editing. **Save** or Control/Command + S commits immediately and returns to reading. Cancelling an edit cannot roll back an earlier autosave. Keep the tab open after a network interruption so saves can retry. If another tab changed the same body, save your draft as a private copy or export it before reopening. A new encrypted copy requires a new password. Compare both versions before merging.

## Visibility and encryption

| Choice | Who can read | Server behavior |
| --- | --- | --- |
| Private | Owner | Normal content remains readable in the DB and its backups. No public link or MCP. |
| Team | Signed-in team members | Eligible for MCP and optional analysis. Internet sharing requires a separate action. |
| Private + encrypted | Owner with document password | Encrypted body and files, with metadata available to the owner. |
| Team + encrypted | Authorized reader with document password | Team can see the title and tags. The body is unavailable to MCP and server search. |

Change visibility on the page. Switching to Private revokes public access. Returning to Team does not restore the old link. Existing children retain their own visibility. Public links expose the whole bundle, attachments and later updates. Revoking a link blocks future access but cannot revoke previously downloaded copies.

### Whole-page protection

1. Enable encryption for a new Markdown or HTML page, choose encrypted import, or open **Encrypt document** on an owned page.
2. Enter **at least 10 characters** and tap **four additional digits** on the onscreen pad. Repeat both parts. Leading zeroes are valid. The prefix is NFC-normalized and counted as Unicode code points. This is independent of your account password.
3. Unlock in the browser, then lock again using the padlock or leave the page. A reload requires unlocking again. Downloads from an unlocked document are plaintext.
4. To remove encryption, unlock and confirm **Remove document encryption**. Check the visibility first. This restores ordinary server-readable content, attachments and history, and restores script execution for HTML.

Use HTTPS and a WebAssembly-capable browser. Key derivation uses Argon2id in a worker and authenticated encryption protects the payload. Titles, public tags, owner, timestamps, sizes, revision and tree position remain metadata. Encryption revokes existing public links and archives prior discussions. Earlier backups and already exported copies do not change. There is no recovery service for a lost document password.

### Protect just a passage

In Markdown type `/encrypt` in a paragraph, table cell or nested list. Enter a unique block password and write the sensitive material directly inside the block. The block uses a password without the document keypad. Click to unlock locally. Closing the dialog locks it again. Edit and save encrypted, or remove protection to turn the text back into ordinary Markdown.

Only the block text is protected. Surrounding text, separately linked files and old revisions are outside its scope. Encrypting an existing selection does not erase previous plaintext. Whole-page decryption leaves independent block passwords intact. The block content is excluded from server analysis.

## Search and tags

- **Current page** searches the open page locally, including a currently unlocked page. The query stays in the browser. Move between matches without sending that content to the server.
- **All files** sends the query to the server. It covers authorized titles, authors, filenames, searchable text and public tags. Encrypted bodies and filenames stay excluded even if a browser has unlocked them.
- **Tags** requires all specified tags. Add up to 20 tags of 40 characters each, separated by spaces or commas. Keep secrets out of visible metadata.
- **AI search** is separate. [Register a Gemini key and approve sources](gemini.md). An indexed count describes eligible material and does not imply that every attachment was analyzed.

## Comments and versions

Select text on a readable Team Markdown page and open the comment action. Use a page-level comment for a general question. Type `@` and choose by display name or ID. Replies can be nested. The notification bell shows new comments on your pages, replies to you and mentions. A recipient gets one notification for overlapping cases and none for their own action.

Open a thread to inspect the original passage and surrounding text. Changes can detach a quote. Review context before editing it. The comments view can show an annotated source using `<!-- [CC] … [/CC] -->`. Ordinary source editing, file and ZIP exports and `wikigent_read` omit internal comments. Agents must use [the dedicated comment tools](mcp.md).

Use **Version history** on an owned Markdown page to compare saved bodies and inspect attachments. Restoring a version writes a new revision. Numbers can skip when metadata changes without a new content snapshot. Comments do not create body versions. Whiteboards use separate live state. Do not rely on Markdown history as a substitute for a [complete backup](operations.md).
