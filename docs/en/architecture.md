# Architecture and data flows

[Wikigent](../../README.en.md) · [한국어](../ko/architecture.md)

## 1. Runtime layout

```mermaid
flowchart LR
  U["Browser"] -->|"HTTPS"| P["Reverse proxy"]
  C["Agent client"] -->|"stdio"| M["mcp.mjs"]
  M -->|"HTTPS + MCP token"| P
  P -->|"HTTP / WebSocket"| S["Node.js · server.mjs"]
  S --> A["dist · Astro / Starlight"]
  S --> R["API · session and page checks"]
  R --> D[("SQLite WAL · library")]
  R --> B["Whiteboard rooms"]
  B --> D
  R --> I["Analysis and indexing"]
  I --> D
  I --> K[("Server key volume")]
  I --> G["Gemini API"]
  D --> X["Snapshot worker"]
  K --> X
  X --> O["Private S3 bucket"]
```

One Node.js process serves the static app, API and board rooms. [server.mjs](../../server.mjs) checks the authenticated account and page access before serving data. SQLite WAL stores users, token hashes, pages, file bytes, versions, discussions and indexes. A single instance needs no separate vector database, collaboration service or local language model.

## 2. Write path and conflicting edits

```mermaid
sequenceDiagram
  participant E as Browser or MCP
  participant A as Page API
  participant D as SQLite
  E->>A: Read page and current revision
  A->>D: Check identity and visibility
  D-->>E: Entry, files and revision N
  E->>A: Save changed files with N
  A->>D: Verify writer and current revision
  alt Writer and revision match
    A->>D: Commit files and new revision
    A->>D: Update history and invalidate stale indexes
    A-->>E: Updated page and revision
  else Page changed
    A-->>E: Reject stale write
    E->>A: Read latest version before reconciliation
  end
```

A page owns an entry and supporting files. [app.js](../../src/app.js) tracks the revision during autosave. A conflicting body edit in another tab prevents a stale overwrite. For Markdown versions, passage anchors and annotated source see [review.mjs](../../review.mjs), [anchors.mjs](../../anchors.mjs) and [cc.mjs](../../cc.mjs). Comment activity is separate from content revisions. [site.mjs](../../site.mjs) serves HTML relative to the page bundle.

## 3. Access boundaries and key handling

```mermaid
flowchart TD
  R["Read request"] --> V{"Authorized for page?"}
  V -->|"No"| Z["No content"]
  V -->|"Yes"| E{"Page encrypted?"}
  E -->|"Yes"| L["Browser receives encrypted bundle"]
  L --> K["Password + Argon2id worker"]
  K --> P["Browser-only plaintext view"]
  E -->|"No"| F["Ordinary page files"]
  F --> T{"Team and analysis approved?"}
  T -->|"Yes"| A["Eligible text or selected media"]
  T -->|"No"| N["No Gemini indexing"]
  C["API or S3 credential"] --> H["Browser creates encrypted envelope"]
  H --> DB[("Database ciphertext")]
  DB --> S["Server loads matching private key"]
  S --> Q["Authenticate outbound request"]
```

Visibility selects the accounts allowed to read a page. Encryption limits what the server can process. The [browser vault](../../src/vault.js) opens protected content locally. Titles and tags remain metadata. `/encrypt` covers only the chosen text. [Server credentials](../../ai/credentials.mjs) can be decrypted by the server for external calls. Restrict administrative access to both the database and private key.

## 4. Indexing and retrieval

```mermaid
flowchart TB
  W["Approved file or watched update"] --> C{"Eligible and changed?"}
  C -->|"No"| X["Skip or reuse current analysis"]
  C -->|"Yes"| F["Extract text or prepare supported media"]
  F --> G["Gemini summary and passages"]
  G --> E["Embedding 2 · 768 dimensions"]
  E --> S[("SQLite index")]
  U["Question"] --> Q["Query embedding"]
  S --> A["Filter accessible sources"]
  A --> V["Cosine ranking"]
  Q --> V
  A --> L["Keyword ranking for hybrid"]
  U --> L
  L --> H["Reciprocal rank fusion"]
  V --> H
  H --> D["Ranked passages"]
  D --> M["Gemini generates cited paragraphs"]
  M --> B["Validate source references and link pages"]
```

[Ordinary file search](../../search.mjs) runs independently. The [refresh worker](../../ai/refresh.mjs) checks approval and freshness. [Retrieval](../../ai/files.mjs) combines top keyword and semantic ranks in hybrid mode. Semantic-only mode omits keyword ranking. [Gemini output](../../ai/gemini.mjs) is checked for valid evidence references. [MCP](../../mcp.mjs) constructs page URLs from cited IDs and the configured origin. The model never needs to generate the URL.

## 5. Live whiteboard synchronization

```mermaid
sequenceDiagram
  participant A as Account A
  participant S as Board room
  participant D as SQLite
  participant B as Account B
  A->>S: Open board with session
  B->>S: Open same board with session
  S->>D: Check access and load state
  S-->>A: Scene and rights
  S-->>B: Scene and rights
  A->>S: Changed elements
  S->>D: Persist accepted updates
  S-->>B: Broadcast changes
  B->>S: Reconnect and reconcile pending edits
  S-->>A: Merged scene updates
```

The [client](../../src/board-client.js) and [collaboration server](../../boards.mjs) prefer the `/collab/<id>` WebSocket. HTTP long polling at `/api/collab/<id>` shares the same room and identity checks. Reconnection reconciles element versions and change identifiers. Concurrent edits to a single shape can resolve to one side.

## 6. Snapshot and verification

```mermaid
flowchart LR
  D[("Live database")] --> B["SQLite online backup"]
  B --> I["Integrity and foreign key checks"]
  K["Server key"] --> E["Encrypted archive"]
  I --> E
  E --> S["S3 upload"]
  S --> H["Download and compare SHA-256"]
  S --> R["Recovery key and original password"]
  R --> V["Authenticate and verify snapshot"]
  V --> T["Fresh data and key directories"]
```

[Backup](../../ops/backup.mjs) packages a complete database snapshot with the server key. [Restore](../../ops/restore.mjs) verifies it in a new directory and suspends S3 scheduling and automatic AI refresh. A separate [database clone](../../ops/clone-db.mjs) lacks the server key. Use the [operations guide](operations.md) to rehearse a recovery.
