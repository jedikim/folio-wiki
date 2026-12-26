# <img src="public/favicon.svg" width="38" alt=""> Wikigent · Wiki for Agent

**한국어** · [**English README**](README.en.md) · [日本語](docs/ja/README.md)

**Wikigent는 사람과 AI 에이전트가 함께 문서를 작성하고 관리하는 설치형 위키입니다.** 사람은 브라우저에서, 에이전트는 MCP(모델 컨텍스트 프로토콜)를 통해 같은 문서를 읽고 편집합니다.

예를 들어 회의록의 출시 일정에 “출시일이 바뀌었나요?”라는 댓글을 남기고 에이전트에게 확인을 요청할 수 있습니다. 에이전트는 관련 문서를 찾아 출처와 함께 답글을 남기고, 편집 권한이 있으면 회의록의 해당 문장만 수정할 수 있습니다.

[빠른 시작](#빠른-시작) · [상세 사용법](#상세-사용법) · [Gemini 설정](docs/ko/gemini.md) · [MCP 등록](docs/ko/mcp.md)

## 주요 기능

- **MCP 연동** — Claude Code, Codex, Gemini CLI 등에서 Wikigent를 사용할 수 있습니다.
  - **문서 작성 및 편집** — 에이전트가 Markdown과 HTML 문서를 만들고 수정합니다. 이미지, CSS, JavaScript 파일이 담긴 폴더도 하나의 문서로 등록할 수 있습니다.
  - **의미 검색과 하이브리드 검색** — Gemini로 질문의 의미와 가까운 내용을 찾습니다. 하이브리드 검색은 키워드 일치도까지 반영합니다. `wikigent_ask`는 답변과 함께 출처 문서 링크, 파일 경로, 버전을 제공합니다.
  - **댓글을 바탕으로 문서 수정** — 에이전트가 인라인 댓글을 읽고 해당 부분만 수정한 뒤 답글을 남길 수 있습니다. 저장 전에는 문서 버전을 확인해 다른 사람의 변경 사항을 덮어쓰지 않도록 합니다.
- **문서별 공개 범위와 암호화** — 각 문서를 비공개 또는 팀 공개로 설정합니다. 공개 범위와 별개로 Markdown과 HTML 문서를 암호화하거나 암호화를 해제할 수 있습니다. 본문과 첨부 파일은 브라우저에서 복호화하며, 열람 권한이 있는 사용자는 제목과 태그로 문서를 검색할 수 있습니다.
- **Markdown 편집** — 편집 결과를 바로 확인하는 위지윅(WYSIWYG) 모드와 원문 편집 모드를 지원합니다. 변경 사항은 자동으로 저장됩니다.
  - **표와 목록** — 표의 셀 안에 여러 줄을 입력하고, 목록과 체크리스트에 하위 항목을 추가할 수 있습니다. 슬래시 명령어로 블록을 삽입하고 드래그 앤 드롭으로 옮길 수 있습니다.
  - **인라인 댓글** — 본문에서 문장이나 단어를 선택해 댓글을 달고 답글을 남길 수 있습니다. `@아이디`로 팀원을 멘션하면 해당 팀원에게 알림이 전송됩니다.
  - **부분 암호화** — `/encrypt`로 비밀번호나 API 키 같은 민감한 텍스트를 별도의 비밀번호로 보호합니다.
  - **다이어그램·코드·수식** — draw.io와 Mermaid 다이어그램, Excalidraw 화이트보드, 구문 강조를 지원하는 코드 블록, KaTeX 수식을 삽입할 수 있습니다.
  - **이미지와 동영상** — 이미지와 동영상을 본문에 넣고 YouTube, Vimeo, Loom, Spotify, SoundCloud 콘텐츠를 문서 안에서 재생할 수 있습니다.
  - **PDF와 Office 문서** — PDF는 클릭하면 내장 뷰어에서 바로 열립니다. Word, PowerPoint, Excel 문서는 파일 카드로 첨부할 수 있습니다.
  - **링크와 일정** — `[[`를 입력해 다른 문서를 찾아 연결합니다. 외부 링크, 날짜와 시간, 진행 상태도 본문에 표시할 수 있습니다.
- **인터랙티브 HTML** — Jodit 위지윅 편집기나 소스 편집기로 HTML을 작성합니다. 에이전트는 HTML, CSS, JavaScript로 데이터를 필터링할 수 있는 표나 대화형 차트를 만들 수 있습니다.
- **실시간 화이트보드** — 여러 팀원이 동시에 그림을 그릴 수 있습니다. 작성자는 계정별로 편집 권한을 지정하며, 연결이 끊어지면 재접속할 때 변경 사항을 동기화합니다.
- **문서 관리와 협업** — 문서 트리와 즐겨찾기로 문서를 정리하고 전체 파일, 현재 페이지 또는 태그를 검색합니다. Markdown 문서의 이전 버전을 비교하거나 복원할 수 있습니다.
- **S3 백업 및 복원** — 데이터베이스와 서버 키를 암호화해 매일 지정한 시각에 S3 호환 스토리지에 백업합니다. 백업 파일을 다시 다운로드해 무결성을 검증하며, 복구할 때는 원하는 시점의 백업을 선택합니다. SQLite 데이터베이스만 별도로 복제할 수도 있습니다.
- **한국어·영어·일본어 지원** — 기본 언어는 한국어입니다. 로그인 화면이나 사이드바에서 표시 언어를 바꿔도 문서 내용은 그대로 유지됩니다.

## 빠른 시작

macOS 또는 Linux에서 Docker로 Wikigent를 설치하는 방법입니다. **문서를 작성하고 파일을 검색하는 데는 GitHub 계정이나 Gemini API 키가 필요하지 않습니다.**

### 1. Docker 실행하기

Mac에서는 [Docker Desktop](https://docs.docker.com/desktop/)과 [OrbStack](https://docs.orbstack.dev/quick-start) 중 하나를 설치하고 실행합니다. Linux에서는 [Docker Engine](https://docs.docker.com/engine/install/)과 [Docker Compose 플러그인](https://docs.docker.com/compose/install/linux/)을 설치합니다.

터미널에서 다음 두 명령어를 실행합니다. Compose 버전과 Docker 서버 정보가 오류 없이 표시되면 설치를 시작할 수 있습니다.

```sh
docker compose version
docker info
```

### 2. Wikigent 설치하기

1. [**Wikigent 설치 파일(.zip)**](https://github.com/jedikim/wikigent/releases/download/v0.16.0/wikigent-0.16.0-compose.zip)을 다운로드해 새 폴더에 압축을 풉니다.
2. `compose.yaml`과 `install.sh`가 있는 폴더에서 터미널을 엽니다. Mac에서는 터미널에 `cd`와 공백 한 칸을 입력한 뒤 폴더를 터미널 창으로 끌어다 놓고 Enter를 눌러도 됩니다.
3. 다음 명령어를 실행합니다. 설치 스크립트가 Docker 이미지를 자동으로 다운로드하므로 처음 설치할 때는 인터넷 연결이 필요합니다.

   ```sh
   bash install.sh
   ```

4. `admin >` 프롬프트가 나타나면 **관리자 비밀번호(10~200자)**를 입력하고 Enter를 누릅니다. 확인을 위해 같은 비밀번호를 한 번 더 입력합니다. 입력한 문자는 화면에 표시되지 않습니다. 작은따옴표(`'`)와 역슬래시(`\`)는 사용할 수 없습니다.
5. **설치 완료** 메시지가 표시될 때까지 기다립니다.

> [!IMPORTANT]
> 설치 폴더의 숨김 파일 `.env.compose`에는 초기 관리자 비밀번호가 평문으로 저장됩니다. 이 파일은 본인만 읽을 수 있도록 관리하고, 설치 폴더를 공유하거나 Git에 올리지 마세요.

### 3. 로그인하고 첫 문서 만들기

1. 설치한 컴퓨터에서 [Wikigent](http://127.0.0.1:18740)를 엽니다.
2. 아이디 **`admin`**과 설치할 때 설정한 비밀번호로 로그인합니다.
3. **새 문서**를 누르고 제목을 입력합니다. **문서 유형**에서 **Markdown**을 선택하고 **만들기**를 누릅니다.
4. 본문을 작성하고 **저장**을 누릅니다.

이후에는 Docker를 실행하고 같은 주소로 접속하면 됩니다. 컨테이너를 직접 중지했다면 설치 폴더에서 `docker compose --env-file .env.compose start`를 실행합니다.

## 상세 사용법

| 주제 | 한국어 | English |
| --- | --- | --- |
| Docker Compose와 Portainer 설치, 업데이트, S3 백업 및 복원 | [설치 및 운영](docs/ko/operations.md) | [Operations](docs/en/operations.md) |
| 계정, 문서 관리, 검색, 공개 범위, 암호화, 댓글 | [사용 가이드](docs/ko/guide.md) | [User guide](docs/en/guide.md) |
| 표와 목록, 미디어와 다이어그램 삽입, HTML, 화이트보드 | [편집기 사용법](docs/ko/editor.md) | [Editors](docs/en/editor.md) |
| Gemini API 키 발급, 모델 선택, 비용, 검색 색인, 문제 해결 | [Gemini 설정](docs/ko/gemini.md) | [Gemini](docs/en/gemini.md) |
| 에이전트별 MCP 서버 등록, 연결 확인, 도구 사용 예시 | [MCP 연동](docs/ko/mcp.md) | [MCP](docs/en/mcp.md) |
| Mermaid 구성도, 데이터 흐름, 접근 권한 | [시스템 구조](docs/ko/architecture.md) | [Architecture](docs/en/architecture.md) |
| 사용된 오픈소스 및 라이선스 | [오픈소스 목록](docs/ko/oss.md) | [Dependencies](docs/en/oss.md) |

Wikigent는 [MIT 라이선스](LICENSE)로 배포합니다. 포함된 라이브러리와 글꼴에는 각각의 라이선스가 적용됩니다.
