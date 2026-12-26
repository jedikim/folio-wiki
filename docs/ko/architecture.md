# 설계 구조와 데이터 흐름

[Wikigent](../../README.md) · [English](../en/architecture.md)

## 1. 서비스 구성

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

정적 앱과 API를 한 Node.js 프로세스가 제공합니다. [server.mjs](../../server.mjs)가 계정과 문서 접근 권한을 확인한 뒤 문서별 파일과 API를 제공합니다. SQLite WAL에는 계정, 토큰 해시, 문서, 파일 바이트, 버전, 토론과 색인이 들어갑니다. 기본 설치에는 별도의 벡터 DB, 외부 협업 서버 또는 로컬 LLM이 필요 없습니다. 서버를 한 인스턴스로 실행합니다.

## 2. 편집, 저장과 충돌 처리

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

한 페이지의 시작 파일과 관련 파일을 하나의 묶음으로 관리합니다. [app.js](../../src/app.js)는 자동 저장 중 최신 버전을 추적합니다. 같은 본문을 다른 탭에서 바꾸면 원본을 덮어쓰지 않도록 저장을 거절합니다. Markdown 버전 처리와 구절 위치는 [review.mjs](../../review.mjs), [anchors.mjs](../../anchors.mjs), [cc.mjs](../../cc.mjs)를 참조하세요. 댓글 추가와 본문 버전 저장은 별개입니다. HTML은 [site.mjs](../../site.mjs)에서 문서 경로를 기준으로 제공합니다.

## 3. 공개 범위와 키 관리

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

공개 범위는 접근 가능한 계정을, 문서 암호화는 서버가 처리할 수 있는 내용을 결정합니다. [브라우저 금고](../../src/vault.js)는 암호화 문서를 로컬에서 엽니다. 태그와 제목 등 메타데이터는 남습니다. `/encrypt`는 해당 텍스트만 보호합니다. [서버 자격 증명](../../ai/credentials.mjs)은 외부 호출을 위해 서버가 복호화하므로 DB와 개인키를 함께 읽을 수 있는 운영자의 권한을 제한해야 합니다.

## 4. 분석과 검색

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

[일반 파일 검색](../../search.mjs)과 AI 색인은 별도입니다. [갱신 작업](../../ai/refresh.mjs)은 승인 상태와 변경 여부를 확인합니다. [검색 모듈](../../ai/files.mjs)은 키워드와 의미 순위의 상위 후보를 결합합니다. 의미 검색은 키워드 순위를 제외합니다. [Gemini 응답](../../ai/gemini.mjs)의 인용 번호를 검증하고 [MCP](../../mcp.mjs)는 인용된 문서에만 현재 서버 주소의 링크를 만듭니다. 모델에 문서 URL 생성을 맡기지 않습니다.

## 5. 화이트보드 동기화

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

[보드 클라이언트](../../src/board-client.js)와 [협업 서버](../../boards.mjs)는 `/collab/<id>` WebSocket을 우선 사용하고 필요하면 `/api/collab/<id>` 롱 폴링으로 전환합니다. 두 경로는 같은 세션 인증과 보드 방을 공유합니다. 재연결 시 도형 버전과 변경 식별자를 비교합니다. 같은 도형을 동시에 바꾼 경우 한쪽 변경이 선택될 수 있습니다.

## 6. 백업과 검증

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

[백업](../../ops/backup.mjs)은 실행 시점의 전체 DB와 서버 키를 묶습니다. [복원](../../ops/restore.mjs)은 새 디렉터리에서 검증 후 전환하며 S3 일정과 AI 자동 갱신을 중단합니다. 별도 [SQLite 복제](../../ops/clone-db.mjs)에는 서버 키가 포함되지 않습니다. [운영 절차](operations.md)에서 복구 연습 방법을 확인하세요.
