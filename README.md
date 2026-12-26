# <img src="public/favicon.svg" width="38" alt=""> Wikigent · Wiki for Agent

**사람은 브라우저에서, AI 에이전트는 MCP로 같은 문서를 읽고 고치는 설치형 위키입니다.** 사람이 회의록에 질문을 남기면 에이전트가 관련 문서를 찾아 근거를 제시하고, 허용된 구절을 고친 뒤 댓글로 답할 수 있습니다.

**한국어** · [English](README.en.md) · [日本語](docs/ja/README.md)

## 주요 기능

- **MCP 지원** — Claude Code, Codex, Gemini CLI 등에서 `wikigent` 서버 연결
  - HTML과 Markdown 문서를 생성·저장·편집합니다. 이미지, CSS, JavaScript가 든 폴더도 한 문서로 올릴 수 있습니다.
  - Gemini로 **의미 검색**을 하거나 키워드와 의미를 합친 **하이브리드 검색**을 합니다. `wikigent_ask`는 답변과 함께 인용 문서 링크·파일 경로·버전을 반환합니다.
  - 위치 댓글과 답글을 읽고 지정한 구절만 수정하거나 답글을 답니다. 수정 시 버전 번호로 덮어쓰기를 방지합니다.
- **문서별 공개 범위와 암호화** — 비공개와 팀 공개를 선택하고 Markdown·HTML은 별도로 암호화하거나 해제합니다. 본문과 첨부파일은 브라우저에서 복호화합니다. 제목·태그는 접근 권한이 있는 사용자에게 검색됩니다.
- **Markdown 편집** — 화면 편집과 원문 편집, 자동 저장, 슬래시 명령, 드래그 앤 드롭, 여러 줄 표, 중첩 목록·체크리스트
  - **암호화 텍스트** — `/encrypt`로 비밀번호나 키 값 등 민감한 구절을 별도 비밀번호로 보호합니다. 새 블록에 바로 입력하세요. 과거에 평문으로 저장한 버전과 첨부파일은 이 기능으로 보호되지 않습니다.
  - **그림과 코드** — draw.io, Mermaid 도형과 스타일, Excalidraw 화이트보드, 구문 강조 코드 블록, KaTeX 수식
  - **미디어와 파일** — 이미지·동영상, YouTube·Vimeo·Loom·Spotify·SoundCloud 플레이어, 클릭해서 여는 내장 PDF 뷰어, Word·PowerPoint·Excel 등은 파일 카드로 첨부
  - **문서 연결** — `[[`로 내부 문서 검색, 외부 링크, 날짜·시간, 상태 표시
- **HTML과 JavaScript** — Jodit 화면 편집기와 원문 편집기를 제공합니다. 에이전트는 HTML·CSS·JS로 필터가 있는 표나 대화형 차트 같은 **DHTML**을 만들어 올릴 수 있습니다. 암호화한 HTML에서는 스크립트 실행을 차단합니다.
- **실시간 화이트보드** — 계정별 공동 편집 권한, 자동 저장, 재접속, Markdown 안에서 보드 열기
- **문서 관리와 협업** — 접을 수 있는 문서 트리, 즐겨찾기, 전체 파일·현재 페이지·태그 검색, 위치 댓글과 `@아이디` 알림, Markdown 버전 비교·복원
- **S3 전체 백업·복원** — S3 호환 저장소에 DB와 서버 키 저장소를 매일 암호화해 백업하고 재다운로드로 검증합니다. 별도 SQLite 복제도 가능합니다.
- **한국어·English·日本語** — 로그인 화면과 사이드바에서 언어를 바꿉니다. 기본은 한국어이며 문서 내용은 자동 번역하지 않습니다.

## 처음 설치하기 · 내 컴퓨터에서 실행

**준비물**은 macOS 또는 Linux 컴퓨터와 Docker입니다. Gemini 키와 GitHub 계정은 나중에 필요한 기능을 켤 때만 준비하세요.

### 1. Docker를 켭니다

Mac에서는 [Docker Desktop](https://docs.docker.com/desktop/)을 설치한 뒤 앱을 실행하세요. Linux 서버에서는 [Docker Engine](https://docs.docker.com/engine/install/)과 [Compose 플러그인](https://docs.docker.com/compose/install/linux/)을 설치합니다. 터미널에서 아래 두 명령이 오류 없이 끝나면 준비된 것입니다.

```sh
docker compose version
docker info
```

### 2. 설치 파일을 받고 실행합니다

[**Wikigent 설치 파일 다운로드 (.zip)**](https://github.com/jedikim/wikigent/releases/download/v0.16.0/wikigent-0.16.0-compose.zip) → 압축을 풀고 **`compose.yaml`과 `install.sh`가 보이는 폴더**에서 터미널을 여세요. Mac에서는 터미널에 `cd `를 입력하고 한 칸 띄운 뒤 해당 폴더를 끌어 넣고 Enter를 눌러도 됩니다. 다음 한 줄을 실행하세요.

```sh
bash install.sh
```

- 앱 이미지가 자동으로 내려옵니다. 처음에는 인터넷 연결이 필요합니다.
- `admin >`이 나오면 **직접 정한 10~200자 비밀번호**를 입력하고 Enter를 누릅니다. 같은 비밀번호를 한 번 더 입력하세요. 입력 중 화면에 글자가 보이지 않는 것이 정상입니다. 작은따옴표와 역슬래시는 피하세요.
- **설치 완료**가 나올 때까지 기다립니다. 이 폴더는 그대로 보관하세요. 숨김 파일 `.env.compose`에 초기 비밀번호가 저장되므로 공유하거나 Git에 올리지 마세요.

### 3. 로그인하고 첫 문서를 만듭니다

같은 컴퓨터에서 **[Wikigent 열기](http://127.0.0.1:18740)** → 아이디 **`admin`** → 방금 정한 비밀번호로 로그인합니다. **새 문서 → Markdown**을 골라 제목과 본문을 입력하고 **저장**을 누릅니다. Gemini나 MCP 설정 없이 여기까지 사용할 수 있습니다.

다음부터는 설치를 반복할 필요가 없습니다. Docker를 실행한 뒤 같은 주소로 접속하세요. 직접 중지했다면 설치 폴더에서 `docker compose --env-file .env.compose start`를 실행합니다.

| 다음에 할 일 | 안내 |
| --- | --- |
| 다른 PC에서 접속, Portainer, 업데이트, 백업·복구 | [서버 설치와 운영](docs/ko/operations.md) |
| Gemini 키를 등록하고 첫 자료 검색 | [Gemini 시작하기](docs/ko/gemini.md) |
| Codex, Claude Code, Gemini CLI에 등록 | [MCP 연결하기](docs/ko/mcp.md) |

## 안내서

| 하고 싶은 일 | 한국어 | English |
| --- | --- | --- |
| 설치, Compose, Portainer, 업데이트, S3, 복구 | [설치·운영](docs/ko/operations.md) | [Operations](docs/en/operations.md) |
| 계정, 문서, 검색, 권한, 암호화, 댓글 | [사용법](docs/ko/guide.md) | [User guide](docs/en/guide.md) |
| 표와 목록, 임베드, HTML, 보드 | [에디터](docs/ko/editor.md) | [Editors](docs/en/editor.md) |
| 키 발급, 모델, 비용, 색인, 검색, 문제 해결 | [Gemini](docs/ko/gemini.md) | [Gemini](docs/en/gemini.md) |
| 에이전트 연결과 도구별 예제 | [MCP](docs/ko/mcp.md) | [MCP](docs/en/mcp.md) |
| Mermaid 설계도, 데이터 흐름, 권한 경계 | [구조](docs/ko/architecture.md) | [Architecture](docs/en/architecture.md) |
| 직접 사용하는 오픈소스와 라이선스 | [구성 요소](docs/ko/oss.md) | [Dependencies](docs/en/oss.md) |

Wikigent는 [MIT 라이선스](LICENSE)로 배포합니다. 포함된 라이브러리·글꼴에는 각각의 라이선스가 적용됩니다.
