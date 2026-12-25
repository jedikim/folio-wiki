# Folio Wiki

5명 내외의 팀이 Markdown 문서와 정적 HTML 사이트를 함께 보관하는 오픈소스 위키입니다. PC와 모바일에서 문서를 편집하고, 같은 문서를 Claude Code, Codex, Gemini CLI에서 MCP로 관리할 수 있습니다.

## 설치

Node.js 24 이상과 npm, curl, tar, shasum이 필요합니다. macOS와 Linux용 빌드 스크립트를 포함합니다.

```sh
npm ci
npm run build
umask 077
openssl rand -hex 24 > .env.password
ADMIN_PASSWORD_FILE=.env.password npm start
```

처음에만 관리자 계정을 생성합니다. 기존 설치에서 비밀번호 파일을 다시 만들면 저장된 비밀번호와 달라집니다. 기본 주소는 http://127.0.0.1:18740 이며 기본 아이디는 `admin`입니다. `ADMIN_USER`, `HOST`, `PORT`, `DATA_DIR`로 초기 이름과 실행 환경을 지정합니다. 서버를 외부에서 사용할 때는 HTTPS를 적용하세요.

## 사용법

- 왼쪽 아래 계정 메뉴에서 관리자가 팀원을 추가합니다. 공개 회원가입은 없습니다. 모든 팀원이 서로의 문서를 열람하고 내려받을 수 있고, 작성자가 수정·삭제·공개합니다.
- 로그인 화면, 사이드바, 공유 화면에서 한국어·영어·일본어를 선택할 수 있습니다. 기본값은 한국어이며 기기별 브라우저에 선택을 저장합니다. 언어를 바꾸면 화면을 다시 불러오므로 먼저 문서를 저장하세요. 사용자가 작성한 글과 파일명은 그대로 유지됩니다.
- **전체 문서**에서 내 문서를 다른 행 가운데로 끌어 하위 문서로 만들거나 위아래 가장자리에 놓아 순서를 바꿉니다. 화살표로 하위 문서를 접고 펼 수 있습니다. 터치 화면에서는 문서 제목 아래의 **하위 문서 추가**와 **문서 이동**을 이용하세요. 상위 문서를 삭제해도 하위 문서는 최상위에 남습니다. 소유권과 공개 링크는 문서마다 독립적입니다.
- 별표는 내 **즐겨찾기**에만 적용됩니다. Ctrl/⌘ K로 제목·작성자·시작 파일 본문을 검색합니다. HTML은 시작 파일의 소스도 검색합니다.
- **새 문서**로 Markdown 또는 HTML 초안을 만듭니다. 첫 저장 전에는 브라우저 안에서만 편집합니다. 취소하거나 새로고침하면 저장 전 초안은 사라집니다. **저장** 또는 Ctrl/⌘ S로 변경을 반영합니다. 다른 세션이 먼저 저장했다면 덮어쓰기를 거절합니다. 이때 파일 메뉴에서 작업본을 ZIP으로 보관할 수 있습니다.
- 문서함에 **폴더, 파일 또는 ZIP을 드롭**하거나 **가져오기**에서 선택하고 시작 파일을 지정합니다. 중첩 폴더는 폴더 또는 ZIP으로 가져오세요. 폴더 드롭을 지원하지 않는 환경에서는 **폴더 선택** 또는 **ZIP 열기**를 이용하세요. 숨김 파일과 node_modules는 건너뜁니다. 문서당 최대 3,000개 파일, 합계 128 MiB입니다. 브라우저가 ZIP과 업로드 본문을 메모리에서 처리하므로 대용량 파일은 PC 사용을 권합니다.
- **파일 및 내보내기**에서 개별 파일 또는 전체 ZIP을 받습니다. 편집 중에는 파일 추가·교체·제거와 JS, CSS 등 텍스트 원문 수정도 됩니다. 시작 파일은 제거할 수 없습니다.
- **공유**에서 공개 링크를 만들면 링크를 가진 누구나 해당 문서, 하위 파일 전체, 이후 수정 내용을 볼 수 있습니다. 공유 해제는 다음 요청부터 적용됩니다. 이미 받은 복사본은 회수되지 않습니다.

### Markdown

빈 줄에 `/`를 입력하거나 도구 모음의 +를 누릅니다. 제목, 목록, 링크, 표, 인용문, 코드, 이미지, 동영상, Mermaid, draw.io 등을 선택합니다. 명령은 [src/editor.js](src/editor.js)의 `commands` 배열에 이름, 아이콘, 동작, 검색어를 추가해서 확장할 수 있습니다.

편집 중에 `/task`로 체크리스트를 만들고 `/page`로 팀 문서를 연결하세요. 일반 문단 왼쪽의 손잡이를 끌어 순서를 바꿉니다. 사진과 동영상은 본문에 드롭하거나 붙여 넣어 삽입합니다. **저장**하면 체크 상태와 변경된 순서가 Markdown에도 반영됩니다. 공유 문서에 팀 문서 링크를 넣어도 대상 문서의 열람 권한은 그대로입니다.

````md
![설계도](media/plan.png)

![video](media/demo.mp4)

```mermaid
flowchart LR
  Draft --> Review --> Publish
```
````

동영상은 Folio의 Markdown 확장 문법으로 표시합니다. 재생 가능한 코덱은 브라우저에 따라 다릅니다. draw.io는 편집 가능한 .drawio XML과 .drawio.png 미리보기를 함께 저장합니다. 편집 화면에서 그림을 두 번 눌러 다시 엽니다. Mermaid와 draw.io는 모두 자체 호스팅합니다. 편집기가 지원하지 않는 Markdown 확장이나 원시 HTML은 화면 편집 후 바뀔 수 있으므로 원문 모드를 사용하세요.

### HTML 사이트

저장한 HTML, CSS, JavaScript, 이미지 등은 정적 파일로 실행됩니다. 보기 화면은 스크립트가 실행되는 샌드박스이며, 화면 편집은 스크립트를 멈추고 HTML 본문을 편집합니다. 브라우저가 DOM을 직렬화하면서 마크업이 바뀔 수 있습니다. 원문을 그대로 유지하려면 원문 편집이나 MCP를 이용하세요.

사이트는 문서별 하위 경로에 있습니다. HTML과 CSS의 일반적인 루트 경로는 제공 시점에 보정합니다. 일반적인 JS fetch, XMLHttpRequest, 동적 이미지, ES 모듈의 루트 경로도 보기 화면에서 문서 폴더로 연결합니다. 자체 import map, 엄격한 CSP, 직접 생성한 절대 URL 등의 경우 상대 경로를 권장합니다. ZIP과 개별 파일 내보내기에는 런타임 보정 코드를 넣지 않습니다. 서버 코드, 쿠키, localStorage, 서비스 워커, 최상위 창 이동 등이 필요한 앱은 지원 대상에서 제외됩니다. 외부 네트워크 요청은 가능합니다. 신뢰할 수 있는 콘텐츠만 가져오고 파일에 자격 증명을 포함하지 마세요. 내부 파일 URL은 한 문서에 대한 임시 접근 권한을 포함하므로 공유에는 반드시 공식 공유 링크를 사용하세요.

## MCP 연결

계정 메뉴에서 **MCP 키 발급**을 누르고 저장소 루트의 `.env.mcp`에 아래 두 값을 저장합니다. 접근 권한은 600으로 제한하세요. 키는 1년간 유효하며 재발급·폐기·비밀번호 변경 시 기존 키가 무효화됩니다. MCP는 문서의 공개 설정이나 사용자 계정을 변경할 수 없습니다.

```dotenv
FOLIO_URL=https://wiki.example.org
FOLIO_TOKEN=your-personal-token
```

이 폴더에서 CLI를 시작하면 Claude Code는 [.mcp.json](.mcp.json), Codex는 [.codex/config.toml](.codex/config.toml), Gemini CLI는 [.gemini/settings.json](.gemini/settings.json)을 사용합니다. 클라이언트가 요구하는 프로젝트 신뢰와 서버 승인은 직접 확인하세요. 다른 작업 폴더에서 쓸 때는 클라이언트 설정의 명령을 `node`, 인수를 이 저장소의 `mcp.mjs` 절대 경로로 지정합니다. 원격 서버에 MCP 포트를 열 필요가 없습니다.

| 도구 | 용도 |
| --- | --- |
| folio_list | 제목 검색, 100건 단위 조회 |
| folio_describe | 파일 목록과 최신 revision 조회 |
| folio_read | 원문 또는 Base64 읽기 |
| folio_create | Markdown 문서나 정적 사이트 생성 |
| folio_update | 최신 revision으로 여러 파일 저장·삭제, 제목·시작 파일 변경 |
| folio_delete | 전체 문서와 공유 링크 삭제 |

각 파일에는 `path`와 `text`, `base64`, `local` 중 하나를 전달합니다. 이미지·비디오가 많으면 로컬 `inbox/` 아래에 배포할 파일만 놓고 폴더를 지정합니다. `FOLIO_INBOX`로 전용 폴더를 바꿀 수 있습니다. 홈 디렉터리나 저장소 전체를 지정하지 마세요. 다음은 `inbox/demo/index.html`과 모든 하위 자산을 올리는 folio_create 인수입니다.

```json
{"title":"시연 페이지","kind":"html","entry":"index.html","folder":"demo"}
```

`folio_create`와 `folio_update`에 `parent`로 상위 문서 ID를 지정할 수 있습니다. 수정 시 생략하면 기존 위치를 유지하고 `null`은 최상위로 이동합니다. 문서를 옮긴 후에는 최신 revision을 다시 조회하세요.

## 구조와 운영

[Astro Starlight](https://github.com/withastro/starlight)의 StarlightPage와 사용자 정의 컴포넌트로 정적 화면을 빌드합니다. Tiptap이 Markdown을 처리하고 Node.js 서버가 인증, 파일 호스팅, API를 제공합니다. SQLite WAL 데이터베이스에 계정, 토큰 해시, 문서와 바이너리를 저장합니다. 인스턴스 한 개로 운영하세요. 초기 빌드에서 draw.io 배포 소스를 다운로드하고 SHA-256을 검사합니다. 빌드 이후에는 별도 다이어그램 서버가 필요 없습니다.

### Portainer

한 개의 독립 Docker 환경에 접근 가능한 Portainer용입니다. 로컬 `.env`에 `portainer_server`와 `portainer_token`을 설정합니다. 이 스크립트는 Portainer 주소와 Docker 호스트의 내부 IP가 같다고 가정합니다. 다른 경우 배포 전에 [ops/deploy.py](ops/deploy.py)의 바인딩 주소를 조정하세요.

```sh
python3 ops/portainer.py
npm run build
python3 ops/build.py v0.3.0
python3 ops/deploy.py v0.3.0
```

빌드 대상은 지정된 소스 파일과 dist로 한정합니다. 최초 배포 시 `.env.admin`에 무작위 초기 암호를 만들고 서버에는 해시를 전달합니다. 이후 새 이미지 태그로 두 스크립트를 다시 실행합니다. `folio-wiki` 스택의 기존 볼륨은 유지됩니다. 관리자 암호 변경은 계정 메뉴를 사용하세요.

리버스 프록시는 루트 경로 전체를 내부 포트 18740으로 전달하고 원래 Host 헤더를 유지합니다. API가 Base64로 업로드하므로 최대 문서 크기를 사용하려면 프록시 요청 본문 한도를 180 MiB 이상으로 구성하세요. 접근 로그에는 공유 키와 파일 접근 키가 남을 수 있어 경로를 마스킹하세요.

백업은 서버를 중지한 상태에서 /app/data 볼륨 전체를 복사하거나 SQLite 온라인 백업을 사용합니다. 백업은 비공개로 보관하세요. 실행 중인 DB 파일 하나만 복사하면 WAL의 최신 기록이 빠질 수 있습니다.

### 검증

```sh
npx playwright install chromium firefox webkit
npm run test:all
npm audit
```

테스트는 별도 임시 데이터베이스를 씁니다. `npm run verify:live`는 실제 배포 점검용입니다. 동일 작성자의 .env.admin과 .env.mcp를 사용하고 임시 HTML·Markdown 문서를 생성합니다. 합성 데이터의 공개 링크를 잠시 활성화한 뒤 해제하고 테스트 문서를 삭제합니다.

## 라이선스

Folio Wiki는 MIT 라이선스입니다. draw.io는 Apache-2.0이며 각 구성 요소의 라이선스는 별도 적용됩니다. 빌드 결과의 NOTICE.txt와 draw/LICENSE를 참고하세요.
