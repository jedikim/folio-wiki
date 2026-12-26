# 설치 및 운영

[한국어 README](../../README.md) · [English](../en/operations.md)

처음 설치한다면 [빠른 시작](../../README.md#빠른-시작)의 ZIP 파일을 사용합니다. 설치 스크립트가 Docker 이미지를 다운로드하고 관리자 계정을 설정합니다. **이미 설치를 마쳤다면 아래의 수동 설치 단계를 다시 실행할 필요가 없습니다.**

| 목적 | 방법 |
| --- | --- |
| 설치 스크립트 없이 서버 설정 | [Docker Compose로 직접 설치하기](#docker-compose로-직접-설치하기) |
| 이미지 레지스트리에 연결할 수 없는 경우 | [릴리스에서 이미지 다운로드하기](#릴리스에서-이미지-다운로드하기) |
| 코드 수정 및 개발 | [소스 코드로 실행하기](#소스-코드로-실행하기) |
| 다른 기기에서 접속 | [리버스 프록시 설정하기](#리버스-프록시-설정하기) |
| 데이터베이스와 서버 키를 함께 보관 | [S3 자동 백업 설정하기](#s3-자동-백업-설정하기) |
| 장애 발생 시 이전 상태로 복구 | [S3 백업에서 복원하기](#s3-백업에서-복원하기) |
| 기존 서버에 새 버전 적용 | [업데이트하기](#업데이트하기) |

Wikigent는 하나의 서버 프로세스에서 SQLite 데이터베이스와 화이트보드 연결을 관리합니다. 같은 데이터베이스를 여러 서버 인스턴스에서 동시에 사용하지 마세요.

## Docker Compose로 직접 설치하기

macOS 또는 Linux에서 [시크릿을 지원하는 Docker Compose](https://docs.docker.com/compose/how-tos/use-secrets/), curl, OpenSSL을 준비합니다. 지원하는 Linux 이미지 아키텍처는 AMD64와 ARM64입니다. Mac의 Docker에서도 Linux 이미지를 사용합니다.

아래 명령어는 `wikigent` 폴더를 만들고 설정 파일을 다운로드한 뒤 초기 관리자 비밀번호를 무작위로 생성합니다. `set -C`는 기존 비밀번호 파일을 덮어쓰지 않도록 합니다. 같은 이름의 폴더가 이미 있으면 다른 위치에서 시작합니다.

```sh
mkdir wikigent && cd wikigent
curl -fLO https://github.com/jedikim/wikigent/releases/download/v0.16.0/compose.yaml
umask 077
( set -C; printf 'WIKIGENT_ADMIN_PASSWORD=%s\n' "$(openssl rand -hex 24)" > .env.compose )
docker compose --env-file .env.compose up -d --wait
docker compose --env-file .env.compose ps
```

상태가 `healthy`로 표시되면 다음 순서로 로그인합니다.

1. 설치 폴더의 `.env.compose`를 로컬 편집기로 열어 `WIKIGENT_ADMIN_PASSWORD=` 뒤의 값을 확인합니다.
2. 같은 컴퓨터에서 [Wikigent](http://127.0.0.1:18740)를 열고 아이디 `admin`과 방금 확인한 비밀번호를 입력합니다.
3. 계정 메뉴에서 **비밀번호 변경**을 선택합니다. 초기 비밀번호는 데이터베이스를 처음 만들 때만 사용하므로 파일의 값을 바꿔도 기존 계정의 비밀번호는 변경되지 않습니다.

`.env.compose`에는 초기 비밀번호가 평문으로 저장됩니다. 파일 권한은 소유자만 읽고 쓸 수 있도록 `600`으로 유지합니다. Docker Compose는 컨테이너 안에 초기 비밀번호를 파일로 전달합니다.

### 설정 항목과 데이터 저장 위치

| 설정 | 기본값과 용도 |
| --- | --- |
| `WIKIGENT_IMAGE` | 기본 이미지는 `ghcr.io/jedikim/wikigent:0.16.0`입니다. 로컬 이미지 이름이나 다른 버전의 태그를 지정할 수 있습니다. |
| `WIKIGENT_BIND`, `WIKIGENT_PORT` | 기본 주소는 `127.0.0.1`, 포트는 `18740`입니다. 처음에는 설치한 컴퓨터에서만 접속할 수 있습니다. |
| `WIKIGENT_ADMIN_USER` | 초기 관리자 아이디입니다. 기본값은 `admin`이며 영문, 숫자, 밑줄, 하이픈을 조합해 1~32자로 지정합니다. |
| `WIKIGENT_ADMIN_PASSWORD` | 초기 비밀번호는 10~200자입니다. 컨테이너 내부 경로는 `/run/secrets/admin_password`입니다. |
| `library` 볼륨 | `/app/data`에 SQLite 데이터베이스와 미리 쓰기 로그(WAL)를 저장합니다. 계정, 문서, 첨부 파일, 버전 기록이 포함됩니다. |
| `keys` 볼륨 | `/app/keys`에 Gemini와 S3 인증 정보를 복호화하는 서버 개인 키를 저장합니다. 데이터베이스와 같은 설치 환경에서 만든 키가 필요합니다. |
| `WIKIGENT_S3_HTTP_ORIGIN` | 기본값은 비어 있습니다. HTTPS를 사용하기 어려운 내부망에서만 허용할 HTTP 서버의 주소와 포트를 정확히 지정합니다. |

### 중지하고 다시 시작하기

설치 폴더에서 필요한 명령어만 실행합니다. 기존 볼륨을 계속 사용하려면 Compose 프로젝트 이름과 설치 폴더를 유지합니다.

```sh
# 상태 확인
docker compose --env-file .env.compose ps

# 서버 중지
docker compose --env-file .env.compose stop

# 중지한 서버 다시 시작
docker compose --env-file .env.compose start
```

> [!WARNING]
> `docker compose down -v`는 문서와 서버 키가 들어 있는 볼륨까지 삭제합니다. 서버를 잠시 중지할 때는 `stop`을 사용합니다.

## 릴리스에서 이미지 다운로드하기

이미지 레지스트리에 연결할 수 없다면 GitHub 릴리스에서 서버의 CPU에 맞는 이미지 파일을 다운로드할 수 있습니다. `compose.yaml`과 `.env.compose`가 있는 폴더에서 다음 명령어를 실행합니다. 다른 기기에서 다운로드하는 경우에는 `arch`를 실제 서버에 맞게 `amd64` 또는 `arm64`로 지정합니다.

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

위 명령어는 SHA-256 체크섬을 검증한 뒤 이미지를 불러옵니다. 다음 실행에도 같은 이미지를 사용하려면 `.env.compose`에 `WIKIGENT_IMAGE` 값을 지정합니다. 예를 들어 ARM64 서버에서는 `WIKIGENT_IMAGE=wikigent:0.16.0-arm64`를 사용합니다.

## 소스 코드로 실행하기

Node.js 24, npm, Git, curl, tar, shasum, OpenSSL이 필요합니다. 운영 중인 폴더와 별도의 작업 폴더에서 빌드합니다. 빌드 과정에서 지정된 버전의 draw.io를 다운로드해 SHA-256 체크섬을 확인하고 `dist/`에 정적 파일을 생성합니다.

```sh
git clone --branch v0.16.0 https://github.com/jedikim/wikigent.git wikigent-src
cd wikigent-src
npm ci
npm run build
umask 077
( set -C; openssl rand -hex 24 > .env.password )
ADMIN_PASSWORD_FILE=.env.password npm start
```

기본값은 `HOST=127.0.0.1`, `PORT=18740`, `DATA_DIR=data`입니다. `WIKIGENT_KEY_DIR`을 지정하지 않으면 데이터 폴더 아래의 `.keys`를 사용합니다. 최초 관리자 아이디는 `ADMIN_USER`로 지정합니다. 환경 변수에 `ADMIN_HASH` 또는 `ADMIN_PASSWORD`가 설정되어 있으면 `.env.password`보다 우선합니다.

직접 빌드한 Docker 이미지를 사용하려면 위에서 시작한 서버를 먼저 중지합니다. 소스 코드 폴더에서 `npm run build`를 완료하고, 수동 설치 절차에 따라 `.env.compose`를 만든 뒤 다음 명령어를 실행합니다. 소스 코드로 실행한 서버와 Compose로 실행한 서버는 기본 데이터 저장 위치가 다릅니다.

```sh
docker build -t wikigent:local .
WIKIGENT_IMAGE=wikigent:local docker compose --env-file .env.compose up -d --pull never --wait
```

## Portainer로 배포하기

다음 스크립트는 Portainer에서 독립형 Docker 환경 한 개를 관리하는 경우에 사용합니다. Python 3를 설치하고, 저장소 최상위 폴더에서 `npm ci`를 실행합니다.

로컬 `.env` 파일에 `portainer_server`와 `portainer_token`을 설정합니다. 파일 권한은 `600`으로 제한합니다. 스크립트는 Portainer와 Docker 호스트의 내부 IP 주소가 같다고 가정합니다. 주소가 다르면 배포 전에 [ops/deploy.py](../../ops/deploy.py)에서 포트를 연결할 주소를 확인합니다.

```sh
python3 ops/portainer.py
npm run build
python3 ops/build.py v0.16.0
python3 ops/deploy.py v0.16.0
```

첫 배포 때 스크립트가 `.env.admin`에 초기 관리자 비밀번호를 생성하고 서버에 비밀번호 해시를 전달합니다. 이 파일은 비공개로 보관합니다. 업데이트할 때는 빌드와 배포 명령어에 동일한 새 버전 태그를 지정합니다. 기존 스택의 볼륨은 유지됩니다.

## 리버스 프록시 설정하기

다른 기기에서 접속할 때는 HTTPS로 서비스할 도메인을 설정합니다. 리버스 프록시가 별도 서버에 있다면 `WIKIGENT_BIND`를 해당 프록시에서 접근할 수 있는 내부 IP 주소로 바꾸고 방화벽에서 접근을 제한합니다.

- 사이트의 루트 경로 전체를 Wikigent의 포트로 전달합니다. 기본 포트는 `18740`입니다. 원래의 `Host` 헤더를 유지합니다.
- 화이트보드의 `/collab/` 경로에서 WebSocket 연결을 허용합니다. 사용할 수 없는 환경에서는 `/api/collab/` 경로에 대한 HTTP 롱 폴링 요청을 허용합니다.
- 파일을 Base64로 전송할 때 요청 크기가 커집니다. 문서당 최대 용량을 사용하려면 프록시의 요청 본문 크기 제한을 180 MiB 이상으로 설정합니다.
- 접근 로그에 공유 링크, 임시 파일 주소, 인증 헤더, 요청 본문이 그대로 남지 않도록 설정합니다.

## S3 자동 백업 설정하기

1. Amazon S3 또는 S3 호환 스토리지에 비공개 전용 버킷을 만듭니다. 백업 경로에 대한 업로드, 멀티파트 업로드, 다운로드 권한을 부여합니다. 백업 보관 기간과 버전 관리 정책은 스토리지에서 설정합니다.
2. 관리자 계정으로 로그인하고 **S3 자동 백업**을 엽니다. **매일 실행 시각**과 **시간대**에 원하는 값을 지정합니다. 예를 들어 한국 시간으로 매일 새벽 3시에 백업하려면 `03:00`과 `Asia/Seoul`을 선택합니다.
3. **저장소 연결 설정**에서 버킷, 리전, 폴더를 입력합니다. AWS를 사용하면 호환 서버 주소를 비워 둡니다. 다른 서비스는 `https://storage.example.org`처럼 버킷 경로를 제외한 주소를 입력합니다.
4. 액세스 키 ID와 비밀 액세스 키를 전용 입력란에 입력하고 관리자 비밀번호를 확인합니다. **새 복구 키 파일 받기**를 누른 뒤 다운로드한 `.key` 파일을 다시 선택합니다.
5. **저장하고 첫 백업 실행**을 누릅니다. 서버가 데이터베이스와 서버 키를 함께 암호화해 `.wcb` 파일로 업로드합니다. 업로드한 파일을 다시 다운로드해 SHA-256 해시를 비교합니다.
6. **마지막 검증 성공** 시각과 **마지막 백업 경로**를 확인합니다. 별도 환경에서 복원을 시험합니다.

> [!IMPORTANT]
> 복원하려면 **복구 키 파일과 해당 파일을 만들 당시의 관리자 비밀번호**가 모두 필요합니다. 계정 비밀번호를 변경한 뒤에도 복구 키 파일에는 기존 비밀번호가 적용됩니다. 두 항목은 서로 다른 안전한 장소에 보관하고 백업 버킷에 함께 두지 마세요.

매번 전체 데이터를 백업하므로 변경하지 않은 첨부 파일도 백업할 때마다 저장 공간을 차지합니다. 일정을 변경한 뒤에는 **시간 저장**을 누릅니다. 일시 정지하면 예약 작업이 중단되며 **연결 삭제**를 눌러도 이미 저장한 백업 파일은 남습니다.

## S3 백업에서 복원하기

백업을 만든 버전과 동일한 Wikigent 소스 코드로 `npm ci`와 `npm run build`를 실행합니다. 검증한 백업 파일과 복구 키 파일을 접근 권한이 제한된 폴더에 준비합니다. 로컬 `restore.env` 파일의 `ADMIN_PASSWORD`에 복구 키를 만들 당시의 관리자 비밀번호를 설정합니다.

예시의 `/secure/`는 실제 파일을 보관한 경로로 바꿉니다. 복원 대상인 `./recovered`는 아직 존재하지 않는 폴더여야 합니다.

```sh
umask 077
node ops/restore.mjs /secure/snapshot.wcb /secure/recovery.key ./recovered /secure/restore.env
DATA_DIR=./recovered WIKIGENT_KEY_DIR=./recovered/.keys HOST=127.0.0.1 PORT=18741 node server.mjs
```

복원 도구가 백업 파일의 인증 정보와 SQLite 무결성, 외래 키, 서버 키를 검사합니다. 기본적으로 기존 웹 세션, MCP 토큰, 공개 링크를 무효화합니다. 이 정보까지 유지해야 하는 격리된 이전 작업에서는 복원 명령어의 마지막에 `--exact`를 추가합니다. 두 방식 모두 S3 일정은 일시 정지되며 AI 자동 갱신 대상은 다시 선택해야 합니다.

1. 복원한 서버에서 로그인, 문서 수와 공개 범위, 첨부 파일, 버전 기록, 화이트보드, 저장된 API 키를 확인합니다. 암호화한 문서를 열 때는 해당 문서의 비밀번호가 필요합니다.
2. Docker로 옮길 때는 복원한 서버를 먼저 중지합니다. 데이터베이스 파일을 새 `library` 볼륨으로 옮기고 `.keys/gemini-v1.pk8`은 새 `keys` 볼륨의 최상위 폴더에 둡니다.
3. 컨테이너의 `node` 사용자가 두 볼륨을 읽고 쓸 수 있는지 확인합니다. 새 환경에서 검증을 마칠 때까지 기존 볼륨은 보존합니다.

## SQLite 데이터베이스만 복제하기

관리자 계정 메뉴에서 **전체 DB 복제**를 선택하고 관리자 비밀번호를 다시 입력합니다. [SQLite 온라인 백업](https://www.sqlite.org/backup.html)을 사용하므로 서버가 실행 중이어도 특정 시점의 데이터를 하나의 `.sqlite` 파일로 받을 수 있습니다.

복제본에는 계정과 로그인 정보, 공개 링크, 문서, 첨부 파일, 암호문, 화이트보드, 태그, 댓글, 버전 기록이 들어갑니다. 애플리케이션 이미지, 서버 개인 키, 포트 설정, 환경 파일, 브라우저에서 저장하지 않은 내용은 포함되지 않습니다. **복제본 전체가 암호화되지는 않습니다.** 암호화하지 않은 비공개 문서도 읽을 수 있으므로 접근 권한을 제한합니다.

Node.js 24 이상에서 다운로드한 복제본이나 같은 호스트에 있는 원본 데이터베이스의 경로를 지정합니다. 도구는 새 폴더에 복제본을 만들고 데이터 무결성과 외래 키를 검사합니다. 운영 중인 데이터베이스를 덮어쓰지 마세요.

```sh
node ops/clone-db.mjs /path/to/wikigent.sqlite ./restored-data
DATA_DIR=./restored-data PORT=18741 node server.mjs
```

계정 비밀번호와 문서 암호화는 유지됩니다. 기본적으로 웹 세션, MCP 토큰, 기존 공개 링크는 무효화됩니다. 격리된 환경으로 이전하면서 기존 인증 정보를 유지해야 하는 경우에만 마지막 인수로 `--exact`를 사용합니다. 복제 이후 원본과 복제본의 변경 사항은 자동으로 동기화되지 않습니다.

Portainer에서는 새 볼륨을 준비하고 복원한 `wikigent.sqlite`가 컨테이너의 `/app/data`에 위치하도록 연결합니다. 저장된 Gemini 또는 S3 인증 정보를 사용하려면 해당 데이터베이스와 짝을 이루는 서버 개인 키도 별도로 복원합니다.

실행 중인 데이터베이스 파일만 복사하면 WAL에 기록된 최신 변경 사항이 누락될 수 있습니다. 볼륨을 직접 복사할 때는 서버를 중지한 뒤 데이터 볼륨과 키 볼륨을 모두 보관합니다.

## 업데이트하기

1. 전체 백업을 만들고 별도 환경에서 복원할 수 있는지 확인합니다. 현재 이미지 태그, 설치 폴더, 볼륨 이름과 프록시 설정도 기록합니다.
2. 기존 설치의 데이터 볼륨과 키 볼륨을 그대로 사용합니다. 이전 버전의 데이터베이스 파일은 원래 위치와 이름을 유지합니다. 새로 설치하거나 복원하면 `wikigent.sqlite`를 사용합니다. 같은 폴더에 두 버전의 데이터베이스를 함께 두지 않습니다.
3. `.env.compose`에서 `WIKIGENT_IMAGE`에 새 버전 태그가 포함된 이미지 이름을 지정합니다. 설치 폴더에서 다음 명령어를 실행합니다.

```sh
docker compose --env-file .env.compose pull
docker compose --env-file .env.compose up -d --wait
```

4. 로그인, 파일 다운로드, 보드 연결, 검색을 확인합니다. 이전 버전으로 되돌려야 한다면 업데이트 전 백업과 해당 버전의 이미지로 새 볼륨에서 복원합니다.

## 로컬 테스트 실행하기

소스 코드 폴더에서 `npm ci`와 `npm run build`를 완료한 뒤 다음 명령어를 실행합니다.

```sh
npx playwright install chromium webkit
npm test
npx playwright test tests/localization.spec.js --browser=webkit
```

로컬 테스트는 임시 데이터베이스를 사용합니다. `verify:live` 등 원격 검증 스크립트는 대상 위키에 테스트 문서와 공유 링크를 만들므로 별도 테스트 서버와 계정을 사용합니다.
