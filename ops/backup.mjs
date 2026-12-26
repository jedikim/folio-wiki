import { oldEnv } from '../compat.mjs'
import { backup, DatabaseSync } from 'node:sqlite'
import {
  createReadStream,
  createWriteStream,
  mkdtempSync,
  rmSync,
  statSync,
  appendFileSync,
} from 'node:fs'
import {
  createCipheriv,
  randomBytes,
  randomUUID,
  createHash,
} from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { z } from 'zod'
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3'
import { Upload } from '@aws-sdk/lib-storage'

const schedule = z.object({
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  zone: z
    .string()
    .min(1)
    .max(90)
    .refine((zone) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: zone })
        return true
      } catch {
        return false
      }
    }),
})
const config = z
  .object({
    bucket: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/),
    region: z.string().regex(/^[a-z0-9-]{1,48}$/),
    prefix: z.string().regex(/^[a-zA-Z0-9_/-]{0,160}$/),
    endpoint: z
      .string()
      .max(320)
      .refine((s) => {
        if (!s) return true
        if (!URL.canParse(s)) return false
        const u = new URL(s)
        return (
          (u.protocol === 'https:' ||
            (u.protocol === 'http:' &&
              u.origin ===
                (process.env.WIKIGENT_S3_HTTP_ORIGIN ??
                  oldEnv(process.env, 'S3_HTTP_ORIGIN')))) &&
          !u.username &&
          !u.password &&
          u.pathname === '/' &&
          !u.search &&
          !u.hash
        )
      }),
    access: z.string().min(3).max(256),
    secret: z.string().min(8).max(512),
    recovery: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .strict()
function when(zone, date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  )
  return {
    day: parts.year + '-' + parts.month + '-' + parts.day,
    time: parts.hour + ':' + parts.minute,
  }
}
async function* payload(der, dbFile) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(der.length)
  yield length
  yield der
  yield* createReadStream(dbFile)
}
async function digest(stream) {
  const h = createHash('sha256')
  for await (const buf of stream) h.update(buf)
  return h.digest('hex')
}
// Send only authenticated ciphertext. A full readback verifies the object,
// even on S3-compatible servers without built-in checksum support.
async function upload(db, der, c) {
  const folder = mkdtempSync(join(tmpdir(), 'wikigent-s3-'))
  let client
  try {
    const sqlite = join(folder, 'db'),
      file = join(folder, 'archive')
    await backup(db, sqlite, { rate: 256 })
    const copy = new DatabaseSync(sqlite, { readOnly: true })
    try {
      if (
        copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
        copy.prepare('PRAGMA foreign_key_check').get()
      )
        throw Error('snapshot')
    } finally {
      copy.close()
    }
    const nonce = randomBytes(12)
    const header = Buffer.concat([Buffer.from('WCB1'), nonce])
    const cipher = createCipheriv(
      'aes-256-gcm',
      Buffer.from(c.recovery, 'hex'),
      nonce,
    )
    cipher.setAAD(header)
    appendFileSync(file, header, { mode: 0o600 })
    await pipeline(
      payload(der, sqlite),
      cipher,
      createWriteStream(file, { flags: 'a' }),
    )
    appendFileSync(file, cipher.getAuthTag())
    const bytes = statSync(file).size
    const sha = await digest(createReadStream(file))
    const Key = [
      c.prefix.replace(/^\/+|\/+$/g, ''),
      'wikigent-' +
        new Date().toISOString().replace(/[:.]/g, '-') +
        '-' +
        randomUUID().slice(0, 8) +
        '.wcb',
    ]
      .filter(Boolean)
      .join('/')
    client = new S3Client({
      credentials: { accessKeyId: c.access, secretAccessKey: c.secret },
      region: c.region,
      endpoint: c.endpoint || undefined,
      forcePathStyle: !!c.endpoint,
      followRegionRedirects: false,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      maxAttempts: 2,
      requestHandler: { connectionTimeout: 10000, requestTimeout: 120000 },
    })
    const target = { Bucket: c.bucket, Key }
    const transfer = new Upload({
      client,
      params: {
        ...target,
        Body: createReadStream(file),
        ContentLength: bytes,
        ContentType: 'application/octet-stream',
      },
      partSize: Math.max(8 * 1024 * 1024, Math.ceil(bytes / 9000)),
      queueSize: 1,
    })
    await transfer.done()
    const result = await client.send(new GetObjectCommand(target))
    if ((await digest(result.Body)) !== sha) throw Error('verification')
    return { object: Key, bytes, sha, completed: Date.now() }
  } finally {
    der.fill(0)
    client?.destroy()
    rmSync(folder, { recursive: true, force: true })
  }
}
export function remoteBackup({
  db,
  one,
  run,
  check,
  credentials,
  verifyPassword,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS s3_schedule(id INTEGER PRIMARY KEY CHECK(id=1),
    box TEXT NOT NULL, settings TEXT NOT NULL, enabled INTEGER NOT NULL,
    lastDay TEXT, result TEXT, attempted INTEGER, failed INTEGER DEFAULT 0)`)
  const read = () => one('SELECT * FROM s3_schedule WHERE id=1')
  let running = false
  function status() {
    const row = read()
    return {
      wrapping: credentials.publicKey(),
      allowedHttp:
        process.env.WIKIGENT_S3_HTTP_ORIGIN ??
        oldEnv(process.env, 'S3_HTTP_ORIGIN'),
      running,
      enabled: !!row?.enabled,
      settings: row && JSON.parse(row.settings),
      last: row?.result && JSON.parse(row.result),
      attempted: row?.attempted,
      failed: !!row?.failed,
    }
  }
  function unpack(box) {
    return credentials.backupBox(box, (value) =>
      config.parse(JSON.parse(value)),
    )
  }
  async function start(row) {
    running = true
    try {
      run('UPDATE s3_schedule SET attempted=?, failed=1', Date.now())
      const c = unpack(JSON.parse(row.box))
      const result = await upload(db, credentials.readKey(), c)
      const cfg = JSON.parse(row.settings)
      const local = when(cfg.zone)
      run(
        'UPDATE s3_schedule SET result=?,lastDay=?,failed=0',
        JSON.stringify(result),
        local.time >= cfg.time ? local.day : row.lastDay,
      )
    } catch {
      run('UPDATE s3_schedule SET failed=1')
    } finally {
      running = false
    }
  }
  function tick() {
    if (running) return
    const row = read()
    if (!row?.enabled) return
    const cfg = JSON.parse(row.settings)
    const local = when(cfg.zone)
    if (
      local.time >= cfg.time &&
      local.day !== row.lastDay &&
      (!row.failed || Date.now() - row.attempted > 3600000)
    )
      void start(row)
  }
  const timer = setInterval(tick, 15000)
  timer.unref()
  return {
    stop() {
      clearInterval(timer)
    },
    route(path, user, method, body) {
      check(user.kind === 'web' && user.admin, 403)
      if (path === 'admin/s3' && method === 'GET') return status()
      check(method === 'POST', 405)
      check(!running, 409, '이미 데이터베이스를 복제 중입니다.')
      try {
        verifyPassword({ name: user.name, password: body.password })
      } catch (e) {
        if (e.status === 401) e.status = 403
        throw e
      }
      const row = read()
      if (path === 'admin/s3/setup') {
        const c = unpack(body.envelope)
        const { bucket, region, prefix, endpoint } = c
        const cfg = {
          bucket,
          region,
          prefix,
          endpoint,
          ...schedule.parse(body),
        }
        run(
          'INSERT OR REPLACE INTO s3_schedule(id,box,settings,enabled) VALUES(1,?,?,1)',
          JSON.stringify(body.envelope),
          JSON.stringify(cfg),
        )
        void start(read())
      } else {
        check(row, 404)
        if (path === 'admin/s3/run') void start(row)
        else if (path === 'admin/s3/delete') run('DELETE FROM s3_schedule')
        else if (path === 'admin/s3/time') {
          const cfg = { ...JSON.parse(row.settings), ...schedule.parse(body) }
          const enabled = z.boolean().parse(body.enabled)
          const local = when(cfg.zone)
          run(
            'UPDATE s3_schedule SET settings=?,enabled=?,lastDay=?',
            JSON.stringify(cfg),
            +enabled,
            local.time < cfg.time ? null : row.lastDay,
          )
        } else check(false, 404)
      }
      return status()
    },
  }
}
