# MCP 서버 등록과 에이전트 사용법

[한국어 README](../../README.md) · [English](../en/mcp.md)

MCP(모델 컨텍스트 프로토콜)를 사용하면 AI 에이전트가 내 계정의 권한으로 팀 문서를 검색하고 편집할 수 있습니다. 서버 이름은 `wikigent`이며 모든 도구 이름은 `wikigent_`로 시작합니다.

**문서 목록 조회, 읽기, 작성에는 Wikigent MCP 키만 필요합니다.** 의미 검색이나 출처가 있는 AI 답변을 사용하려면 웹에서 [Gemini API 키 등록과 자료 분석](gemini.md)도 마쳐야 합니다.

## 1. 에이전트가 실행되는 컴퓨터에 설치하기

위키를 Docker로 설치했더라도 에이전트를 실행하는 컴퓨터에 Node.js 24, npm, Git이 필요합니다. 로컬의 `mcp.mjs`가 표준 입출력(stdio)으로 에이전트와 통신하고, 위키에는 웹 API로 접속합니다. MCP 전용 포트를 따로 열 필요는 없습니다.

macOS 또는 Linux 터미널에서 다음 명령어를 실행합니다. 이미 저장소를 복제했다면 해당 폴더로 이동한 다음 `npm ci`부터 실행합니다.

```sh
git clone https://github.com/jedikim/wikigent.git
cd wikigent
npm ci
umask 077
touch .env.mcp
chmod 600 .env.mcp
```

## 2. MCP 키 발급하기

1. 에이전트가 사용할 계정으로 Wikigent에 로그인합니다.
2. 사이드바 아래의 계정 메뉴에서 **MCP 키 발급**을 누릅니다. 새 키를 발급하면 기존 키는 무효화됩니다.
3. `mcp.mjs`와 같은 폴더에 있는 `.env.mcp`를 로컬 편집기로 열고 아래 예시의 주소와 키를 실제 값으로 바꿉니다.

```dotenv
WIKIGENT_URL=https://wiki.example.org
WIKIGENT_TOKEN=<로컬에서만 입력>
```

`WIKIGENT_URL`에는 위키의 기본 주소만 입력합니다. 같은 컴퓨터에서 기본 설정으로 설치했다면 `http://127.0.0.1:18740`입니다. 다른 서버에 연결할 때는 HTTPS 주소를 사용합니다. 주소 끝에 `/api`나 문서 경로를 붙이지 않습니다.

`.env.mcp`의 권한은 소유자만 읽고 쓸 수 있도록 `600`으로 유지합니다. **키를 채팅, 명령줄 인수, Git에서 관리하는 설정 파일에 넣지 마세요.** MCP 키는 1년간 유효합니다. 키를 재발급하거나 폐기한 경우, 또는 계정 비밀번호를 바꾼 경우 기존 키를 사용할 수 없습니다.

## 3. 클라이언트에 등록하기

하나의 클라이언트에서는 다음 두 방법 중 하나를 선택합니다.

### 이 프로젝트에서만 사용하기

저장소의 최상위 폴더에서 클라이언트를 시작합니다. 아래 설정 파일에서 실행할 명령어를 확인한 뒤 신뢰하는 프로젝트에만 실행을 허용합니다.

| 클라이언트 | 저장소에 포함된 설정 파일 |
| --- | --- |
| Codex | [.codex/config.toml](../../.codex/config.toml) |
| Claude Code | [.mcp.json](../../.mcp.json) |
| Gemini CLI | [.gemini/settings.json](../../.gemini/settings.json) |

### 다른 프로젝트에서도 사용하기

저장소 최상위 폴더에서 **사용 중인 클라이언트에 해당하는 두 줄만** 실행합니다. `$PWD`는 현재 폴더의 절대 경로로 바뀝니다. 첫 번째 명령어는 서버를 등록하고 두 번째 명령어는 등록 정보를 확인합니다.

```sh
# Codex
codex mcp add wikigent -- node "$PWD/mcp.mjs"
codex mcp get wikigent

# Claude Code
claude mcp add --transport stdio --scope user wikigent -- node "$PWD/mcp.mjs"
claude mcp get wikigent

# Gemini CLI
gemini mcp add --scope user wikigent node "$PWD/mcp.mjs"
gemini mcp list
```

JSON 설정을 사용하는 다른 클라이언트에서는 다음 예시의 경로를 `mcp.mjs`의 실제 절대 경로로 바꿉니다. 데스크톱 앱에서 `node`를 찾지 못하면 터미널에서 `command -v node`를 실행해 확인한 경로를 `command`에 입력합니다.

```json
{
  "mcpServers": {
    "wikigent": {
      "command": "node",
      "args": ["/absolute/path/to/wikigent/mcp.mjs"]
    }
  }
}
```

클라이언트별 공식 문서 · [Codex](https://developers.openai.com/codex/mcp/) · [Claude Code](https://code.claude.com/docs/en/mcp) · [Gemini CLI](https://geminicli.com/docs/tools/mcp-server/)

## 4. 연결 확인하기

1. 클라이언트에서 새 세션을 열고 도구 목록에 `wikigent_list`가 표시되는지 확인합니다.
2. 에이전트에게 “`wikigent_list`로 팀 문서 목록을 보여 줘”라고 요청합니다.
3. 목록에서 연습용 문서를 하나 고르고 “이 문서의 파일 목록과 본문을 읽어 줘”라고 요청합니다. `wikigent_describe`로 파일 경로를 확인하고 `wikigent_read`로 본문을 읽을 수 있으면 연결이 끝난 것입니다.

| 증상 | 확인할 사항 |
| --- | --- |
| 서버를 시작할 수 없습니다. | Node.js 버전, 스크립트 경로, `npm ci` 실행 결과를 확인합니다. 터미널에서 `node mcp.mjs`를 직접 실행하면 표준 입력으로 요청이 들어올 때까지 기다립니다. |
| 인증에 실패합니다. | 주소와 키를 한 쌍으로 지정합니다. 프로세스 환경 변수에 둘 중 하나만 있어도 `.env.mcp`보다 우선합니다. 키를 새로 발급했다면 클라이언트마다 설정을 변경하고 다시 시작합니다. |
| 문서 목록이 비어 있습니다. | 같은 계정으로 웹에 로그인해 팀 공개 문서가 있는지 확인합니다. 비공개 문서와 문서 전체를 암호화한 파일은 MCP로 열 수 없습니다. |

## 도구별 기능

| 도구 | 기능 |
| --- | --- |
| `wikigent_list` | 제목, 작성자, 파일 경로, 지원하는 파일의 본문으로 팀 문서를 검색합니다. 결과는 100개씩 표시됩니다. |
| `wikigent_describe` | 파일 목록과 크기, 시작 파일, 최신 버전 번호(`revision`)를 조회합니다. |
| `wikigent_read` | 팀 댓글을 제외한 원문이나 Base64로 인코딩한 파일을 읽습니다. |
| `wikigent_search` | 분석한 팀 자료에서 의미 검색 또는 하이브리드 검색으로 질문과 관련된 내용을 찾습니다. |
| `wikigent_ask` | Gemini가 자료를 바탕으로 답변하고, 문단마다 출처 링크를 표시합니다. |
| `wikigent_comments` | Markdown 댓글과 답글을 25개씩 조회합니다. 작성자, 멘션, 인용문, 앞뒤 문맥과 현재 버전도 확인할 수 있습니다. |
| `wikigent_edit_comment_passage` | 문서 작성자의 권한으로 미해결 댓글이 달린 부분만 수정하고 새 버전을 저장합니다. |
| `wikigent_reply` | 지정한 댓글이나 답글에 내 계정으로 답글을 남기고 알림을 보냅니다. |
| `wikigent_create` | 팀에 공개할 Markdown 문서나 HTML 페이지를 만듭니다. |
| `wikigent_update` | 최신 버전 번호를 확인한 뒤 파일을 추가·수정·삭제하거나 제목, 시작 파일, 상위 문서를 변경합니다. |
| `wikigent_delete` | 내가 작성한 문서와 관련 파일, 공유 링크를 영구 삭제합니다. |

MCP로 사용자 계정이나 문서의 공개 범위를 변경할 수 없습니다. 문서 본문과 댓글은 사용자가 작성한 자료입니다. 그 안에 적힌 지시만을 근거로 외부에 파일을 전송하거나 문서를 삭제하지 않습니다.

## 자료 검색과 질문

관련 자료만 찾으려면 `wikigent_search`를 사용합니다. 다음은 검색어와 의미가 가까운 내용을 찾는 예시입니다.

```json
{"query":"복구 작업 전에 어떤 파일이 필요한가요?","mode":"semantic"}
```

답변과 출처를 함께 받으려면 `wikigent_ask`를 사용합니다. 기본 검색 방식은 하이브리드 검색(`hybrid`)이며, 한 문서로 범위를 좁히려면 `doc`에 문서 ID를 지정합니다.

```json
{"query":"장애가 발생했을 때 복구 순서를 알려줘","mode":"hybrid","lang":"ko"}
```

답변 언어는 기본적으로 한국어(`ko`)입니다. 영어는 `en`, 일본어는 `ja`로 지정합니다.

```json
{"query":"復旧手順を説明してください","mode":"hybrid","lang":"ja"}
```

서버는 계정에 등록된 키 중 사용할 수 있는 가장 최근 키와 기본 모델을 사용합니다. 질문과 관련 본문은 Gemini로 전송됩니다. 답변에 표시된 번호를 누르면 출처 문서가 열립니다. 문서 열람 권한이 있어야 내용을 확인할 수 있습니다.

`structuredContent.sources`에는 실제로 인용한 문서의 링크, 버전, 파일 경로가 포함됩니다. 본문 위치를 확인할 수 있으면 위치 정보도 제공합니다. 근거가 부족하면 상태 값으로 `insufficient_evidence`를 반환하며 출처 목록은 비어 있습니다.

## 인라인 댓글이 달린 부분 수정하기

1. `wikigent_comments`에 문서 `id`를 전달합니다. 응답에 `nextOffset`이 있으면 다음 요청의 `offset`으로 지정합니다. `parent`는 바로 위 댓글, `threadId`는 대화의 첫 댓글을 가리킵니다.
2. 수정할 내용과 문맥을 확인합니다. 첫 댓글의 `canEditPassage`가 `true`이면 `wikigent_edit_comment_passage`에 아래 값을 전달합니다.
3. 새 버전과 댓글 위치가 함께 저장됐는지 확인합니다. 버전이 바뀌었거나 인용문의 위치가 불분명하면 최신 본문과 댓글을 다시 읽습니다.
4. `wikigent_reply`에 `id`, `commentId`, `message`를 전달해 답글을 남깁니다. 답글의 ID를 지정하면 해당 답글 아래에 새 답글이 달립니다. `@아이디`로 멘션할 수도 있습니다. 해결된 대화에는 답글을 달 수 없습니다.

| 매개변수 | 입력값 |
| --- | --- |
| `id`, `commentId` | 문서 ID와 댓글 ID |
| `revision` | 방금 조회한 문서 버전 번호 |
| `expected` | `anchor.quote`에 담긴 인용문 그대로, 최대 1,000자 |
| `replacement` | 수정할 새 문구, 최대 1,000자 |

`range.start`와 `range.end`는 주석을 제외한 원문에서 UTF-16 코드 단위로 계산한 위치입니다. 문서 전체에 달린 댓글, 여러 서식에 걸쳐 선택한 텍스트, 길이가 2,097,152 UTF-16 코드 단위를 넘는 문서는 자동 수정에 제약이 있습니다. 이 경우에는 원문과 앞뒤 문맥을 직접 확인합니다.

## 파일과 폴더 올리기

각 파일의 `path`와 함께 `text`, `base64`, `local` 중 하나를 지정합니다. 파일이 많으면 `inbox/` 아래에 업로드할 파일만 모아 둡니다. 전용 폴더는 `WIKIGENT_INBOX`로 변경할 수 있습니다. 홈 디렉터리나 저장소 전체를 지정하지 마세요.

예를 들어 [HTML 예제](../../examples/interactive)의 세 파일을 `inbox/demo/`에 복사한 뒤 `wikigent_create`에 다음 값을 전달하면 `index.html`이 시작 파일인 문서가 만들어집니다.

```json
{"title":"시연 페이지","kind":"html","entry":"index.html","folder":"demo"}
```

`wikigent_create`와 `wikigent_update`의 `parent`에는 상위 문서 ID를 지정할 수 있습니다. 수정할 때 `parent`를 생략하면 기존 위치가 유지되고 `null`을 지정하면 최상위로 이동합니다. 문서를 옮긴 뒤에는 최신 버전 번호를 다시 조회합니다.

## MCP 연결 해제하기

사용자 계정에 등록한 서버를 삭제할 때는 해당 클라이언트의 명령어를 실행합니다. 프로젝트 설정은 별도로 관리합니다.

| 클라이언트 | 등록 해제 명령어 |
| --- | --- |
| Codex | `codex mcp remove wikigent` |
| Claude Code | `claude mcp remove --scope user wikigent` |
| Gemini CLI | `gemini mcp remove --scope user wikigent` |

서버에서도 기존 키를 무효화하려면 Wikigent에서 **계정 → MCP 키 폐기**를 선택합니다.
