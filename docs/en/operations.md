# Install, operate and recover Wikigent

[Wikigent](../../README.en.md) · [한국어](../ko/operations.md)

## Choose a deployment

Use Docker Compose on one Linux amd64 or arm64 host, including a Linux container runtime on a Mac. The server owns the SQLite database and live collaboration rooms. Run a single replica. Agents use a separate local Node.js process even if the wiki runs inside Docker.

## Start a new installation

Use a current Compose plugin with [environment-backed secrets](https://docs.docker.com/compose/how-tos/use-secrets/), curl and OpenSSL. Start in a clean directory on macOS or Linux. The noclobber setting protects an existing password file.

```sh
mkdir wikigent && cd wikigent
curl -fLO https://github.com/jedikim/wikigent/releases/download/v0.16.0/compose.yaml
umask 077
( set -C; printf 'WIKIGENT_ADMIN_PASSWORD=%s\n' "$(openssl rand -hex 24)" > .env.compose )
docker compose --env-file .env.compose up -d --wait
docker compose --env-file .env.compose ps
```

Once healthy, visit [the local server](http://127.0.0.1:18740). Sign in as `admin` using only the value after the equals sign in `.env.compose`. Use a local editor. This bootstrap file is plaintext on the host. Keep its permissions at 600. Compose mounts the initial password file. Change the account password from the UI. Editing a bootstrap file cannot reset an existing user.

| Setting | Default and meaning |
| --- | --- |
| `WIKIGENT_IMAGE` | `ghcr.io/jedikim/wikigent:0.16.0`. Override with a local image or pinned tag. |
| `WIKIGENT_BIND`, `WIKIGENT_PORT` | `127.0.0.1`, `18740`. For a proxy on another machine, select the internal interface and restrict inbound access. |
| `WIKIGENT_ADMIN_USER` | `admin`. First initialization only. Use 1–32 ASCII letters, digits, underscores or hyphens. |
| `WIKIGENT_ADMIN_PASSWORD` | Initial 10–200 character password, passed via `/run/secrets/admin_password`. |
| `library` volume | `/app/data` stores SQLite, WAL, accounts, pages, versions and binaries. |
| `keys` volume | `/app/keys` stores the matching server key for API and storage credentials. Protect both volumes. |
| `WIKIGENT_S3_HTTP_ORIGIN` | Empty by default. A specific private HTTP endpoint can be allowed for an internal deployment. Prefer HTTPS. |

Keep the same Compose project name and installation directory. Use `docker compose --env-file .env.compose stop` to stop and `up -d --wait` to resume. **Avoid `down -v` on a real deployment** because it removes the persistent volumes.

## Load a release archive

Use the directory containing `compose.yaml` and `.env.compose` above. Choose the target host’s architecture if downloading elsewhere. To persist the local choice, add the same `WIKIGENT_IMAGE` value to the local environment file.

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

## Build from source

Install Node.js 24, npm, curl, tar and shasum. Build in a clean checkout. The build downloads the pinned draw.io archive, verifies its SHA-256 digest, copies local fonts and PDF assets, then checks generated files for credential patterns.

```sh
git clone --branch v0.16.0 https://github.com/jedikim/wikigent.git wikigent-src
cd wikigent-src
npm ci
npm run build
umask 077
( set -C; openssl rand -hex 24 > .env.password )
ADMIN_PASSWORD_FILE=.env.password npm start
```

Defaults are `HOST=127.0.0.1`, `PORT=18740`, `DATA_DIR=data` and `WIKIGENT_KEY_DIR=<DATA_DIR>/.keys`. Use `ADMIN_USER` at first initialization. Pre-existing `ADMIN_HASH` and `ADMIN_PASSWORD` override the password file. Clear any test overrides.

To build a local image, finish `npm run build` first. Stop the standalone process and prepare `.env.compose` here. Standalone data and Compose volumes are separate by default.

```sh
docker build -t wikigent:local .
WIKIGENT_IMAGE=wikigent:local docker compose --env-file .env.compose up -d --pull never --wait
```

## Portainer and reverse proxy

On a standalone Portainer endpoint the included Python 3 helper builds on the Docker host. It assumes the Portainer host address is also the bind address on the Docker host. Review [deployment settings](../../ops/deploy.py) first. In a private, mode-600 `.env` set `portainer_server` and `portainer_token` locally. Run from the checkout after `npm ci`.

```sh
python3 ops/portainer.py
npm run build
python3 ops/build.py v0.16.0
python3 ops/deploy.py v0.16.0
```

The helper initializes a local `.env.admin` on a new installation and sends a password hash to the server. Keep this file private. Reuse the same stack and volumes for upgrades. Change passwords in the account menu.

Forward the site root to port 18740 through HTTPS. Preserve Host and WebSocket Upgrade for `/collab/`. If the WebSocket upgrade is unavailable, allow long polling under `/api/collab/`. Set a request size limit of at least 180 MiB to handle Base64 uploads at the page limit. Redact share URLs, file tokens, authentication headers and request bodies in logs.

## Create an S3 snapshot

1. Prepare a private S3 or S3-compatible bucket. Limit credentials to the intended prefix and necessary upload, multipart and download operations. Configure retention and versioning on the bucket.
2. Select **Account → Scheduled S3 backups** as an administrator. Choose a time such as `03:00` and a time zone such as `Asia/Seoul`. Set the bucket, region and folder. Leave the endpoint blank for AWS or use a compatible origin such as `https://storage.example.org` without the bucket path.
3. Enter credentials in the dedicated fields and confirm your admin password. Download a recovery key and select that file again. Store the **recovery key and the admin password used to create it** separately from one another and from the bucket. A later password change leaves the original recovery password in effect.
4. Save and run the first backup. Wikigent encrypts the database snapshot and server key store into a `.wcb` object, downloads it again and checks the digest. Check the last verified time and object path. Each object is a full backup, so unchanged media consumes space on each run.
5. Save any schedule changes. Pause to stop future runs. Removing the connection leaves existing objects in storage. Test recovery on an isolated machine.

## Restore an encrypted snapshot

Use a matching source checkout with `npm ci` and `npm run build` completed. Download a verified archive into a protected directory. Create a private `/secure/restore.env` containing the original recovery password under `ADMIN_PASSWORD`. Replace the example paths. Use a new, nonexistent destination.

```sh
umask 077
node ops/restore.mjs /secure/snapshot.wcb /secure/recovery.key ./recovered /secure/restore.env
DATA_DIR=./recovered WIKIGENT_KEY_DIR=./recovered/.keys HOST=127.0.0.1 PORT=18741 node server.mjs
```

The tool authenticates the archive, checks SQLite integrity, foreign keys and the key store, and disables sessions, MCP tokens and public links by default. Only add `--exact` for an isolated migration requiring existing credentials and shares. Either way the S3 schedule is paused and automatic analysis selections must be configured again.

Test sign-in, page counts, visibility, downloads, historical files, boards and encrypted content. You still need document passwords. For Docker, stop the restored test instance, place the restored SQLite data in a fresh `library` volume and `.keys/gemini-v1.pk8` at the root of a fresh `keys` volume. Ensure the container’s node user can access both. Preserve the previous volumes until verified.

## Clone SQLite separately

Choose **Account → Clone database**, confirm the admin password and protect the downloaded copy. The online SQLite snapshot contains accounts, token hashes, links, plaintext private data, ciphertext, history and attachments. It excludes the separate server key, application and host configuration. Never copy a running database file alone because its latest WAL changes may be missing.

```sh
node ops/clone-db.mjs /secure/wikigent.sqlite ./restored-data
DATA_DIR=./restored-data PORT=18741 node server.mjs
```

Use a fresh target. Restore the matching server key separately if you need registered credentials. Keep the existing database filename when upgrading older installations. Avoid placing two database versions together.

## Upgrade and verify

1. Verify a full snapshot first. Record the running image tag, volume names, proxy settings and installation directory.
2. Set a pinned `WIKIGENT_IMAGE`, then run `docker compose --env-file .env.compose pull` and `docker compose --env-file .env.compose up -d --wait`.
3. Test sign-in, files, board reconnect and search. For rollback, restore the pre-upgrade snapshot on fresh volumes with the matching previous image.

For local development, run `npm ci`, `npm run build`, `npx playwright install chromium webkit` and `npm test`. Run `npx playwright test tests/localization.spec.js --browser=webkit` separately. Local tests use a temporary DB. Remote `verify:live` scripts create data and temporary share links. Use isolated test accounts and a disposable server.
