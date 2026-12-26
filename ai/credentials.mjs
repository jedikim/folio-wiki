import { oldEnv, v1, v1Name } from '../compat.mjs'
import {
  generateKeyPairSync,
  createPrivateKey,
  createPublicKey,
  createDecipheriv,
  privateDecrypt,
  constants,
} from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  statSync,
} from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'

const envelope = z
  .object({
    id: z.string().uuid(),
    kid: z.string().regex(/^[0-9a-f]{64}$/),
    iv: z.string().base64().length(16),
    wrapped: z.string().base64().length(512),
    cipher: z.string().base64().min(48).max(708),
  })
  .strict()

const previousLabel = v1Name + ' Gemini'
const currentLabel = 'Wikigent Gemini'

export function credentials({ db, root, one, all, run, hash, check }) {
  db.exec(`CREATE TABLE IF NOT EXISTS ai_keys(
    id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(name) ON DELETE CASCADE,
    label TEXT NOT NULL, kid TEXT NOT NULL, cipher TEXT NOT NULL, iv TEXT NOT NULL, wrapped TEXT NOT NULL,
    UNIQUE(owner,label))`)
  // Older installations stored the branded default in the database. Keep the
  // existing key ID, encrypted envelope and any jobs that reference that ID.
  for (const { id, owner } of all(
    'SELECT id,owner FROM ai_keys WHERE label=? COLLATE NOCASE',
    previousLabel,
  )) {
    let label = currentLabel
    let suffix = 1
    while (
      one(
        'SELECT 1 FROM ai_keys WHERE owner=? AND label=? COLLATE NOCASE',
        owner,
        label,
      )
    )
      label = currentLabel + ' ' + ++suffix
    run('UPDATE ai_keys SET label=? WHERE id=?', label, id)
  }
  const dir =
    process.env.WIKIGENT_KEY_DIR ||
    oldEnv(process.env, 'KEY_DIR') ||
    resolve(root, '.keys')
  const file = resolve(dir, 'gemini-v1.pk8')
  let rsa, pub
  function publicKey() {
    if (pub) return pub
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    if (!existsSync(file)) {
      const pair = generateKeyPairSync('rsa', { modulusLength: 3072 })
      const bytes = pair.privateKey.export({ type: 'pkcs8', format: 'der' })
      try {
        writeFileSync(file, bytes, { mode: 0o600, flag: 'wx' })
      } finally {
        bytes.fill(0)
      }
    }
    if (process.platform !== 'win32')
      check(!(statSync(file).mode & 0o077), 503, '키 저장소 권한을 확인하세요.')
    const data = readFileSync(file)
    try {
      rsa = createPrivateKey({ key: data, type: 'pkcs8', format: 'der' })
    } finally {
      data.fill(0)
    }
    const spki = createPublicKey(rsa)
      .export({ type: 'spki', format: 'der' })
      .toString('base64')
    pub = { kid: hash(spki), spki }
    return pub
  }
  function list(owner) {
    const wrapping = publicKey()
    return {
      wrapping,
      keys: all(
        'SELECT id,label,kid FROM ai_keys WHERE owner=? ORDER BY rowid DESC',
        owner,
      ).map(({ id, label, kid }) => ({
        id,
        label,
        usable: kid === wrapping.kid,
      })),
    }
  }
  function add(owner, body) {
    const { label: requested, envelope: box } = z
      .object({
        label: z
          .string()
          .trim()
          .min(1)
          .max(24)
          .regex(/^[\p{L}\p{N}_ .-]+$/u),
        envelope,
      })
      .strict()
      .parse(body)
    const label =
      requested.toLowerCase() === previousLabel.toLowerCase()
        ? currentLabel
        : requested
    check(
      box.kid === publicKey().kid,
      409,
      '키 저장소가 변경되었습니다. 다시 등록하세요.',
    )
    check(
      one('SELECT count(*) AS n FROM ai_keys WHERE owner=?', owner).n < 10,
      400,
      '계정당 키를 10개까지 등록할 수 있습니다.',
    )
    check(
      !one(
        'SELECT 1 FROM ai_keys WHERE (owner=? AND label=?) OR id=?',
        owner,
        label,
        box.id,
      ),
      409,
      '다른 키 이름을 입력하세요.',
    )
    run(
      'INSERT INTO ai_keys VALUES(?,?,?,?,?,?,?)',
      box.id,
      owner,
      label,
      box.kid,
      box.cipher,
      box.iv,
      box.wrapped,
    )
    return { id: box.id }
  }
  function remove(owner, id) {
    run(
      'DELETE FROM ai_keys WHERE id=? AND owner=?',
      z.string().uuid().parse(id),
      owner,
    )
    return {}
  }
  // Unwrap only for a specific outgoing request. Neither the key nor the
  // provider's error body can be returned as part of an API response.
  function unwrap(owner, row, start, backup = false) {
    const id = row?.id
    check(
      row && row.kid === publicKey().kid,
      403,
      'Gemini 키를 다시 등록하세요.',
    )
    const aad = Buffer.from(
      JSON.stringify([v1 + '-gemini-v1', owner, id, row.kid]),
    )
    let raw, plain
    try {
      try {
        raw = privateDecrypt(
          {
            key: rsa,
            padding: constants.RSA_PKCS1_OAEP_PADDING,
            oaepHash: 'sha256',
            oaepLabel: aad,
          },
          Buffer.from(row.wrapped, 'base64'),
        )
        const bytes = Buffer.from(row.cipher, 'base64')
        const dec = createDecipheriv(
          'aes-256-gcm',
          raw,
          Buffer.from(row.iv, 'base64'),
          { authTagLength: 16 },
        )
        dec.setAAD(aad)
        dec.setAuthTag(bytes.subarray(-16))
        plain = dec.update(bytes.subarray(0, -16))
        dec.final()
        if (!backup && !/^[a-zA-Z0-9_.-]{20,512}$/.test(plain.toString()))
          throw Error()
      } catch {
        check(false, 400, 'Gemini 키를 다시 등록하세요.')
      }
      return start(plain.toString())
    } finally {
      raw?.fill(0)
      plain?.fill(0)
    }
  }
  function send(owner, id, start) {
    return unwrap(
      owner,
      one('SELECT * FROM ai_keys WHERE owner=? AND id=?', owner, id),
      start,
    )
  }
  const backupBox = (row, fn) =>
    unwrap(
      's3:backup',
      envelope.extend({ cipher: z.string().base64().max(6000) }).parse(row),
      fn,
      true,
    )
  return {
    list,
    add,
    remove,
    send,
    publicKey,
    backupBox,
    readKey: () => readFileSync(file),
  }
}
