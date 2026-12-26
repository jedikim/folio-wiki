# 설치, 운영, 백업과 복구

[Wikigent](../../README.md) · [English](../en/operations.md)

## 설치 방식 선택

- 서버 한 대에 설치할 때는 Docker Compose가 간단합니다. CPU는 Linux amd64 또는 arm64를 선택합니다. Mac의 Docker도 Linux 이미지를 사용합니다. 기본 주소는 루프백입니다.
- 소스 수정이나 MCP 실행에는 Node.js 24와 npm을 설치합니다. 웹 서버를 Docker로 실행해도 MCP 클라이언트는 로컬 Node.js로 실행합니다.
- SQLite와 협업 연결을 한 프로세스가 관리합니다. 같은 DB로 복제본 여러 개를 동시에 띄우지 마세요.

## Docker Compose 새 설치

[Compose 환경 비밀값](https://docs.docker.com/compose/how-tos/use-secrets/)을 지원하는 최신 Docker Compose 플러그인, curl과 OpenSSL을 사용합니다. 아래 명령은 빈 설치 디렉터리에서 실행합니다. `set -C`가 기존 비밀번호 파일 덮어쓰기를 방지합니다.

```sh
mkdir wikigent && cd wikigent
curl -fLO https://github.com/jedikim/wikigent/releases/download/v0.16.0/compose.yaml
umask 077
( set -C; printf 'WIKIGENT_ADMIN_PASSWORD=%s\n' "$(openssl rand -hex 24)" > .env.compose )
docker compose --env-file .env.compose up -d --wait
docker compose --env-file .env.compose ps
```

`healthy`가 되면 [로컬 위키](http://127.0.0.1:18740)를 열고 `admin`으로 로그인합니다. `.env.compose`를 로컬 편집기로 열어 등호 뒤 값만 사용합니다. 실행 중인 컨테이너에 초기 비밀번호 파일이 마운트됩니다. 암호 변경은 계정 메뉴에서 합니다. 비밀번호 파일을 고쳐도 기존 DB의 암호는 변경되지 않습니다. `.env.compose`는 호스트의 평문 초기화 파일이므로 권한 600을 유지합니다.

| 설정 | 기본값과 쓰임 |
| --- | --- |
| `WIKIGENT_IMAGE` | `ghcr.io/jedikim/wikigent:0.16.0`. 버전 고정, 로컬 이미지로 대체 가능 |
| `WIKIGENT_BIND`, `WIKIGENT_PORT` | `127.0.0.1`, `18740`. 프록시가 다른 장치에 있다면 내부 인터페이스와 방화벽을 확인 |
| `WIKIGENT_ADMIN_USER` | `admin`. 최초 DB 생성에만 적용. ID는 영문·숫자·밑줄·하이픈 1~32자 |
| `WIKIGENT_ADMIN_PASSWORD` | 신규 계정 초기 비밀번호. 10~200자. Compose가 `/run/secrets/admin_password`로 전달 |
| `library` | `/app/data`. SQLite DB와 WAL. 파일, 버전과 개인정보 포함 |
| `keys` | `/app/keys`. API·저장소 자격 증명 복호화용 개인키. DB와 짝을 맞춰 보관 |
| `WIKIGENT_S3_HTTP_ORIGIN` | 기본 공백. 불가피한 내부 HTTP 호환 서버만 정확한 origin을 지정. HTTPS 권장 |

같은 설치의 Compose 프로젝트명과 디렉터리를 유지합니다. `docker compose --env-file .env.compose stop`으로 중지하고 `up -d --wait`로 다시 시작합니다. `down -v`는 영구 데이터도 삭제하므로 운영 환경에서는 사용하지 마세요.

## 릴리스 이미지 불러오기

위 새 설치 절차에서 `compose.yaml`과 `.env.compose`를 만든 디렉터리를 사용합니다. 다운로드할 기기와 실행할 서버가 다르면 **서버** CPU에 맞는 파일을 선택합니다. 설치 후 `WIKIGENT_IMAGE` 선택을 유지하려면 같은 값을 `.env.compose`에 추가합니다.

```sh
case "$(uname -m)" in
  x86_64|amd64) arch=amd64 ;;
  arm64|aarch64) arch=arm64 ;;
  *) echo "Unsupported architecture" && exit 1 ;;
esac
base=https://github.com/jedikim/wikigent/releases/download/v0.16.0
image="wikigent-0.16.0-linux-$arch.tar.gz"
curl -fLO "$base/$image"
curl -fLO "$base/SHA256SUMS"
grep -F "  $image" SHA256SUMS | shasum -a 256 -c - &&
  docker load -i "$image" &&
  WIKIGENT_IMAGE="wikigent:0.16.0-$arch" docker compose --env-file .env.compose up -d --pull never --wait
```

## 소스 빌드

macOS·Linux에서 Node.js 24, npm, curl, tar와 shasum을 사용합니다. 빌드가 draw.io 고정 버전을 받아 SHA-256 검증을 거치며 `dist/`에 정적 파일을 만듭니다. 작동 중인 운영 폴더에서 직접 빌드하지 마세요.

```sh
git clone --branch v0.16.0 https://github.com/jedikim/wikigent.git wikigent-src
cd wikigent-src
npm ci
npm run build
umask 077
( set -C; openssl rand -hex 24 > .env.password )
ADMIN_PASSWORD_FILE=.env.password npm start
```

기본값은 `HOST=127.0.0.1`, `PORT=18740`, `DATA_DIR=data`, `WIKIGENT_KEY_DIR=<DATA_DIR>/.keys`입니다. 신규 설치의 ID는 `ADMIN_USER`로 지정합니다. 기존에 설정된 `ADMIN_HASH`, `ADMIN_PASSWORD`가 파일보다 우선하므로 테스트 값이 남지 않도록 합니다.

소스에서 Docker 이미지를 만들 때도 `npm run build`를 먼저 마칩니다. 직접 서버를 실행했다면 중지하고 이 작업 디렉터리에 별도의 `.env.compose`를 준비합니다. 소스 실행과 Compose는 기본 데이터 위치가 다릅니다.

```sh
docker build -t wikigent:local .
WIKIGENT_IMAGE=wikigent:local docker compose --env-file .env.compose up -d --pull never --wait
```

## S3 백업 설정

1. S3 또는 S3 호환 스토리지에 전용 비공개 버킷과 접두사를 준비합니다. 해당 경로의 객체 업로드·다운로드 및 멀티파트 업로드에 필요한 권한만 부여합니다. 보관 기간과 버전 정책은 저장소에서 설정합니다.
2. **관리자 계정 → S3 자동 백업**에서 매일 실행할 시각과 IANA 시간대를 지정합니다. 예를 들어 `03:00`, `Asia/Seoul`을 고릅니다. 버킷, 리전, 폴더를 입력합니다. AWS는 주소를 비우고 호환 서버는 `https://storage.example.org`처럼 버킷 경로 없이 입력합니다.
3. 접근 키와 비밀 키를 전용 입력란에 넣고 관리자 비밀번호를 확인합니다. 새 복구 키를 다운로드한 다음 해당 `.key` 파일을 다시 선택합니다. **이 파일과 생성 당시의 관리자 비밀번호**를 백업 버킷과 분리해 각각 보관하세요. 이후 계정 암호를 변경해도 필요한 복구 암호는 그대로입니다.
4. **저장 후 첫 백업**을 실행합니다. 서버는 DB 스냅샷과 서버 키를 암호화한 `.wcb` 객체를 올린 뒤 다시 내려받아 해시를 비교합니다. 마지막 검증 성공 시각과 객체 경로를 확인합니다. 각 객체는 전체 백업이라 변경하지 않은 첨부도 다시 저장됩니다.
5. 일정 변경 후 저장합니다. 일시 정지하면 예정 작업이 멈춥니다. 연결을 삭제해도 저장소의 기존 객체는 남습니다. 백업이 완료된 후 별도의 임시 환경에서 복구를 연습합니다.

## 복원 실습

동일 버전의 소스 체크아웃에서 `npm ci`와 `npm run build`를 마칩니다. 받은 객체와 복구 키를 권한 제한된 폴더로 옮깁니다. 로컬 `/secure/restore.env`에 `ADMIN_PASSWORD`라는 이름으로 **키 생성 당시 암호**를 지정합니다. 경로들은 자신의 보안 디렉터리로 바꿉니다. 대상은 아직 없는 새 폴더여야 합니다.

```sh
umask 077
node ops/restore.mjs /secure/snapshot.wcb /secure/recovery.key ./recovered /secure/restore.env
DATA_DIR=./recovered WIKIGENT_KEY_DIR=./recovered/.keys HOST=127.0.0.1 PORT=18741 node server.mjs
```

도구는 아카이브를 인증하고 SQLite 무결성과 외래 키를 검사합니다. 기본적으로 세션·MCP 토큰·공개 링크를 제거합니다. 격리된 이전에서만 `--exact`를 마지막 인수로 사용합니다. 두 방식 모두 S3 일정은 일시 정지되고 AI 자동 갱신은 다시 선택해야 합니다.

복원 서버에서 로그인, 일반·비공개 문서, 첨부와 버전, 암호화 문서 열기, 보드, 키 사용 여부를 확인합니다. 브라우저 문서 비밀번호는 별도로 필요합니다. Docker로 옮기면 복구 서버를 먼저 정지하고 `wikigent.sqlite`는 새 `library` 볼륨에, `.keys/gemini-v1.pk8`은 새 `keys` 볼륨 루트에 둡니다. 컨테이너의 node 사용자가 읽고 쓸 수 있는지 확인합니다. 이전 볼륨은 검증이 끝날 때까지 보존합니다.

## 기존 설치 업데이트

기존 설치는 원래 데이터 및 키 볼륨을 그대로 연결합니다. 이전 DB 파일은 같은 위치에서 열고 신규 설치와 복구 시에는 `wikigent.sqlite`를 사용합니다. 두 DB를 같은 데이터 폴더에 놓지 마세요. 기존 암호화 문서와 Markdown 확장 문법도 지원합니다.

### 전체 DB 복제와 새 인스턴스 복원

관리자 계정 메뉴의 **전체 DB 복제**에서 관리자 비밀번호를 다시 입력한다. SQLite 온라인 백업으로 운영 중 일관된 시점의 단일 `.sqlite` 파일을 만든다. 계정과 로그인 정보, 공개 링크, 문서와 첨부, 암호문, 보드, 태그, 댓글, 버전 기록을 포함한다. 애플리케이션 이미지, 포트 설정, 별도 환경 파일과 브라우저의 미저장 데이터는 포함되지 않는다. 파일은 전체 암호화되지 않으므로 신뢰할 수 있는 저장소에 보관한다. [SQLite 온라인 백업](https://www.sqlite.org/backup.html)

Node 24 이상에서 소유한 Wikigent 백업 파일이나 동일 호스트의 원본 DB를 입력으로 사용한다. 아래 명령은 원본에 쓰지 않고 새 폴더에 복제한 뒤 무결성과 외래 키를 검사한다. 이미 있는 대상 폴더에는 쓰지 않는다. 운영 중인 DB에 다운로드한 파일을 덮어쓰지 않는다.

```sh
node ops/clone-db.mjs /path/to/wikigent.sqlite ./restored-data
DATA_DIR=./restored-data PORT=18741 node server.mjs
```

기본 복원은 웹 세션·MCP 토큰·기존 공개 링크를 해제하고 계정 비밀번호와 문서 암호화는 유지한다. 세션과 외부 링크까지 필요한 격리된 이전 작업만 마지막 인자로 `--exact`를 사용한다. 두 방식을 비교할 때 각각 새 대상 폴더를 사용한다. 원본과 복제본 사이에 이후 변경은 자동 동기화되지 않는다.

Portainer에서는 새 볼륨을 준비해 복원한 `wikigent.sqlite`를 컨테이너의 `/app/data`에 보이도록 연결한다. 실행 사용자 node에 쓰기 권한을 부여하고 동일 버전의 앱에서 데이터와 로그인, 권한, 첨부파일, 암호화 해제를 검증한 후 전환한다. 기존 데이터 볼륨은 그대로 둔다. 비공개 문서를 만든 뒤에는 해당 권한을 모르는 구버전으로 운영 DB를 열지 않는다.

### Portainer

한 개의 독립 Docker 환경에 접근 가능한 Portainer용입니다. 로컬 `.env`에 `portainer_server`와 `portainer_token`을 설정합니다. 이 스크립트는 Portainer 주소와 Docker 호스트의 내부 IP가 같다고 가정합니다. 다른 경우 배포 전에 [ops/deploy.py](../../ops/deploy.py)의 바인딩 주소를 조정하세요.

```sh
python3 ops/portainer.py
npm run build
python3 ops/build.py v0.16.0
python3 ops/deploy.py v0.16.0
```

빌드 대상은 지정된 소스 파일과 dist로 한정합니다. 최초 배포 시 `.env.admin`에 무작위 초기 암호를 만들고 서버에는 해시를 전달합니다. 이후 새 이미지 태그로 두 스크립트를 다시 실행합니다. `wikigent` 스택의 기존 볼륨은 유지됩니다. 관리자 암호 변경은 계정 메뉴를 사용하세요.

리버스 프록시는 루트 경로 전체를 내부 포트 18740으로 전달하고 원래 Host 헤더를 유지합니다. API가 Base64로 업로드하므로 최대 문서 크기를 사용하려면 프록시 요청 본문 한도를 180 MiB 이상으로 구성하세요. 접근 로그에는 공유 키와 파일 접근 키가 남을 수 있어 경로를 마스킹하세요.

백업은 서버를 중지한 상태에서 /app/data 볼륨 전체를 복사하거나 SQLite 온라인 백업을 사용합니다. 백업은 비공개로 보관하세요. 실행 중인 DB 파일 하나만 복사하면 WAL의 최신 기록이 빠질 수 있습니다.

### 업데이트 순서

1. 전체 백업과 별도 복원 검증을 마칩니다. 기존 이미지 태그, 설치 경로, 볼륨 이름과 프록시 설정을 확인합니다.
2. `WIKIGENT_IMAGE`를 원하는 고정 태그로 설정한 뒤 `docker compose --env-file .env.compose pull`과 `docker compose --env-file .env.compose up -d --wait`를 실행합니다.
3. 로그인, 파일 다운로드, 보드 연결, 검색을 점검합니다. 되돌려야 하면 **업데이트 전 백업과 해당 버전 이미지**로 새 볼륨에서 복구합니다.

### 로컬 테스트

`npm ci`와 `npm run build` 후 `npx playwright install chromium webkit`으로 브라우저를 설치합니다. `npm test`로 기본 Chromium 테스트, `npx playwright test tests/localization.spec.js --browser=webkit`으로 WebKit 언어 테스트를 실행합니다. 로컬 테스트는 임시 데이터베이스를 생성합니다. `verify:live` 등 별도의 원격 검증 스크립트는 대상 위키에 테스트 문서와 공유 링크를 생성하므로 격리된 서버와 테스트 계정을 사용하세요.
