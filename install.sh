#!/usr/bin/env bash
# Run from the extracted release directory with bash install.sh [ko|en|ja].
set +x
set -euo pipefail
umask 077
cd -- "$(dirname -- "$0")"
language=${1:-ko}
say() {
  case "$language" in
    en) printf '%s\n' "$2" ;;
    ja) printf '%s\n' "$3" ;;
    *) printf '%s\n' "$1" ;;
  esac
}
if ! docker compose version >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  say 'Docker와 Compose를 설치하고 Docker를 실행하세요.' 'Install Docker with Compose and start Docker.' 'Compose 対応の Docker を起動してください。'
  exit 1
fi
if [[ ! -f compose.yaml || -e .env.compose || -L .env.compose ]]; then
  say '새 설치용입니다. compose.yaml이 있는 새 폴더에서 실행하세요.' 'Use a new directory with compose.yaml and no .env.compose.' '新規インストール用です。compose.yaml がある新しいフォルダーで実行してください。'
  exit 1
fi
unset WIKIGENT_ADMIN_USER WIKIGENT_ADMIN_PASSWORD WIKIGENT_IMAGE WIKIGENT_BIND WIKIGENT_PORT
compose() { docker compose -f compose.yaml --env-file .env.compose "$@"; }
version=0.16.0
image="ghcr.io/jedikim/wikigent:$version"
say '1/3 Wikigent 이미지를 준비합니다.' '1/3 Preparing the Wikigent image.' '1/3 イメージを準備します。'
if ! docker image inspect "$image" >/dev/null 2>&1 && ! docker pull "$image"; then
  say 'GitHub 릴리스에서 이미지를 받습니다.' 'Downloading the GitHub release image.' 'GitHub リリースから取得します。'
  case "$(docker info --format '{{.Architecture}}')" in
    amd64|x86_64) arch=amd64 ;;
    arm64|aarch64) arch=arm64 ;;
    *) exit 1 ;;
  esac
  archive="wikigent-$version-linux-$arch.tar.gz"
  url="https://github.com/jedikim/wikigent/releases/download/v$version"
  (
    cache=$(mktemp -d)
    cd "$cache"
    curl -fsSLO "$url/$archive"
    curl -fsSLO "$url/SHA256SUMS"
    if command -v sha256sum >/dev/null; then
      grep -F "  $archive" SHA256SUMS | sha256sum -c -
    else
      grep -F "  $archive" SHA256SUMS | shasum -a 256 -c -
    fi
    docker load -i "$archive"
    unlink "$archive"
    unlink SHA256SUMS
    cd ..
    rmdir "$cache"
  )
  image="wikigent:$version-$arch"
fi
say '2/3 admin 비밀번호를 정하세요. 10~200자, 입력은 보이지 않습니다.' '2/3 Choose the admin password. Type 10–200 characters. Input is hidden.' '2/3 管理者パスワードを10〜200文字で入力してください。入力は表示されません。'
while true; do
  printf 'admin > '
  IFS= read -rs password
  printf '\n'
  if [[ ${#password} -lt 10 || ${#password} -gt 200 || "$password" == *"'"* || "$password" == *\\* || "$password" == *$'\r'* ]]; then
    say '10~200자로 입력하고 작은따옴표와 역슬래시는 빼주세요.' 'Use 10–200 characters without single quotes or backslashes.' '10〜200文字で入力してください。単一引用符とバックスラッシュは使えません。'
    continue
  fi
  say '다시 입력하세요.' 'Enter it again.' 'もう一度入力してください。'
  IFS= read -rs confirm
  printf '\n'
  if [[ "$password" == "$confirm" ]]; then break; fi
  say '두 값이 다릅니다.' 'Passwords do not match.' 'パスワードが一致しません。'
done
( set -C; printf "WIKIGENT_ADMIN_PASSWORD='%s'\nWIKIGENT_IMAGE=%s\n" "$password" "$image" > .env.compose )
unset password confirm
say '3/3 서버를 시작합니다. 약 30초 걸립니다.' '3/3 Starting. Allow about 30 seconds.' '3/3 起動中です。約30秒かかります。'
compose up -d --pull never --wait
say '설치 완료 · 아이디 admin' 'Ready · Sign in as admin' 'インストール完了 · ID は admin'
printf '%s\n' 'http://127.0.0.1:18740'
