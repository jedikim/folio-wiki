// Usage: node ops/restore.mjs BACKUP.wcb RECOVERY.key NEW_DATA_DIR ADMIN_ENV_FILE [--exact]
// Authenticate the entire archive before opening any of its contents.
import {
  createReadStream,
  createWriteStream,
  openSync,
  closeSync,
  statSync,
  readSync,
  readFileSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  renameSync,
  mkdtempSync,
  existsSync,
} from 'node:fs'
import {
  createDecipheriv,
  createPrivateKey,
  createPublicKey,
  createHash,
} from 'node:crypto'
import { resolve, dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { DatabaseSync } from 'node:sqlite'
import { parseEnv } from 'node:util'
import { unlockRecoveryFile } from './recovery-key.mjs'
const [file, keyFile, destination, adminFile, flag, ...extra] =
  process.argv.slice(2)
if (!adminFile || (flag && flag !== '--exact') || extra.length)
  throw Error(
    'Usage: node ops/restore.mjs BACKUP.wcb RECOVERY.key NEW_DATA_DIR ADMIN_ENV_FILE [--exact]',
  )
const dest = resolve(destination)
if (existsSync(dest)) throw Error('Destination must be new')
function readAt(file, size, at) {
  const fd = openSync(file, 'r')
  const b = Buffer.alloc(size)
  try {
    if (readSync(fd, b, 0, size, at) !== size) throw Error('Incomplete archive')
  } finally {
    closeSync(fd)
  }
  return b
}
const key = await unlockRecoveryFile(
  readFileSync(keyFile),
  parseEnv(readFileSync(adminFile, 'utf8')).ADMIN_PASSWORD,
)
const size = statSync(file).size
const header = readAt(file, 16, 0)
if (header.toString('ascii', 0, 4) !== 'WCB1')
  throw Error('Unrecognized archive')
const dec = createDecipheriv(
  'aes-256-gcm',
  Buffer.from(key, 'hex'),
  header.subarray(4),
)
dec.setAAD(header)
dec.setAuthTag(readAt(file, 16, size - 16))
const staging = mkdtempSync(join(dirname(dest), '.restore-'))
try {
  const payload = join(staging, 'payload')
  await pipeline(
    createReadStream(file, { start: 16, end: size - 17 }),
    dec,
    createWriteStream(payload, { mode: 0o600, flags: 'wx' }),
  )
  const n = readAt(payload, 4, 0).readUInt32BE()
  if (n > 8192) throw Error('Invalid key length')
  const der = readAt(payload, n, 4)
  const kid = createHash('sha256')
    .update(
      createPublicKey(
        createPrivateKey({ key: der, format: 'der', type: 'pkcs8' }),
      )
        .export({ type: 'spki', format: 'der' })
        .toString('base64'),
    )
    .digest('hex')
  mkdirSync(join(staging, '.keys'), { mode: 0o700 })
  writeFileSync(join(staging, '.keys', 'gemini-v1.pk8'), der, { mode: 0o600 })
  der.fill(0)
  const sqlite = join(staging, 'wikigent.sqlite')
  await pipeline(
    createReadStream(payload, { start: 4 + n }),
    createWriteStream(sqlite, { flags: 'wx', mode: 0o600 }),
  )
  rmSync(payload)
  const db = new DatabaseSync(sqlite)
  try {
    db.exec('PRAGMA trusted_schema=OFF;PRAGMA secure_delete=ON;')
    if (
      db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
      db.prepare('PRAGMA foreign_key_check').get()
    )
      throw Error('Database integrity check failed')
    const s = db.prepare('SELECT box FROM s3_schedule').get()
    if (!s || JSON.parse(s.box).kid !== kid)
      throw Error('Key store does not match snapshot')
    db.exec('UPDATE s3_schedule SET enabled=0, failed=0, attempted=NULL')
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='ai_watch'",
        )
        .get()
    )
      db.exec('DELETE FROM ai_watch')
    if (flag !== '--exact')
      db.exec('DELETE FROM tokens;UPDATE docs SET share=NULL')
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    console.log(
      'Verified documents:',
      db.prepare('SELECT count(*) AS n FROM docs').get().n,
    )
  } finally {
    db.close()
  }
  if (existsSync(dest)) throw Error('Destination already exists')
  renameSync(staging, dest)
  console.log('Restore complete. Schedule paused. Keep .keys private.')
} finally {
  if (existsSync(staging)) rmSync(staging, { recursive: true, force: true })
}
