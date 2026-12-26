import { v1 } from './compat.mjs'
import { documentIndex } from './ai/file-index.mjs'
import { credentials } from './ai/credentials.mjs'
import { assistant } from './ai/index.mjs'
import { remoteBackup } from './ops/backup.mjs'
import {
  fold,
  parseTags,
  fileHit,
  byTag,
  matchesTags,
  byTitle,
} from './search.mjs'
import { vault } from './vault.mjs'
import { stripPrivate } from './cc.mjs'
import { review } from './review.mjs'
import { boards, emptyScene } from './boards.mjs'
import { mount } from './site.mjs'
import { createServer } from 'node:http'
import {
  randomBytes,
  randomUUID,
  createHash,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto'
import {
  createReadStream,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  readFileSync,
  existsSync,
} from 'node:fs'
import { resolve, posix } from 'node:path'
import { DatabaseSync, backup } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { pipeline } from 'node:stream/promises'
import mime from 'mime-types'
import { z } from 'zod'

const root = process.env.DATA_DIR || 'data'
mkdirSync(root, { recursive: true, mode: 0o700 })
// Open an existing library in place, including its WAL and SHM sidecars.
const legacy = resolve(root, v1 + '.sqlite')
const primary = resolve(root, 'wikigent.sqlite')
if (existsSync(primary) && existsSync(legacy))
  throw Error(
    'Two library databases found. Mount only one library in DATA_DIR.',
  )
const db = new DatabaseSync(existsSync(legacy) ? legacy : primary)
db.exec(`
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
PRAGMA secure_delete=ON;
CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY, password TEXT NOT NULL, admin INTEGER);
CREATE TABLE IF NOT EXISTS profiles(name TEXT PRIMARY KEY REFERENCES users(name) ON DELETE CASCADE, displayName TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tokens(hash TEXT PRIMARY KEY, name TEXT REFERENCES users, kind TEXT, expiry INTEGER);
CREATE TABLE IF NOT EXISTS docs(id TEXT PRIMARY KEY, owner TEXT REFERENCES users, title TEXT, kind TEXT, entry TEXT, revision INTEGER, modified INTEGER, share TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS save_receipts(request TEXT PRIMARY KEY, doc TEXT REFERENCES docs ON DELETE CASCADE, revision INTEGER, created INTEGER, UNIQUE(doc,created));
CREATE TABLE IF NOT EXISTS board_access(doc TEXT PRIMARY KEY REFERENCES docs ON DELETE CASCADE,editors TEXT);
CREATE TABLE IF NOT EXISTS files(doc TEXT REFERENCES docs ON DELETE CASCADE, path TEXT, content BLOB, PRIMARY KEY(doc,path));
CREATE TABLE IF NOT EXISTS doc_tags(doc TEXT PRIMARY KEY REFERENCES docs ON DELETE CASCADE, labels TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS stars(name TEXT REFERENCES users, doc TEXT REFERENCES docs ON DELETE CASCADE, PRIMARY KEY(name,doc));
CREATE TABLE IF NOT EXISTS outline(doc TEXT PRIMARY KEY REFERENCES docs ON DELETE CASCADE,parent TEXT REFERENCES docs ON DELETE SET NULL, ordering INTEGER);
CREATE INDEX IF NOT EXISTS hierarchy ON outline(parent,ordering);
CREATE INDEX IF NOT EXISTS recent ON docs(modified DESC);
`)
const one = (sql, ...args) => db.prepare(sql).get(...args)
const all = (sql, ...args) => db.prepare(sql).all(...args)
const run = (sql, ...args) => db.prepare(sql).run(...args)
// Existing libraries keep their team visibility. Only an owner's web
// session may open private content, including metadata and attachments.
if (!one("SELECT 1 FROM pragma_table_info('docs') WHERE name='visibility'"))
  db.exec(
    "ALTER TABLE docs ADD COLUMN visibility TEXT NOT NULL DEFAULT 'team' CHECK(visibility IN ('private','team'))",
  )
const visibility = z.enum(['team', 'private'])
const viewer = (user) => (user.kind === 'web' ? user.name : null)
const visible = (d, user) => d.visibility === 'team' || d.owner === viewer(user)
function transaction(fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const r = fn()
    db.exec('COMMIT')
    return r
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
const secret = () => randomBytes(32).toString('base64url')
const hash = (s) => createHash('sha256').update(s).digest('hex')
const cred = (pw, salt = secret()) =>
  salt + '.' + scryptSync(pw, salt, 64).toString('hex')
function check(ok, status = 400, message = '입력값을 확인해 주세요.') {
  if (!ok) throw Object.assign(new Error(message), { status })
}
const login = z.object({
  name: z.string().regex(/^[a-zA-Z0-9_-]{1,32}$/),
  password: z.string().min(10).max(200),
})
// Login names remain the stable keys for ownership, permissions and mentions.
const displayName = z
  .string()
  .trim()
  .max(50)
  .refine(
    (s) =>
      !/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(s) &&
      (!s || /[^\s\p{Cf}\p{Mn}]/u.test(s)),
  )
const profile = z
  .object({ name: login.shape.name.optional(), displayName })
  .strict()
const profiles = () =>
  all(
    "SELECT name,coalesce(displayName,'') AS displayName FROM users LEFT JOIN profiles USING(name) ORDER BY name",
  )
const nameFor = (id) =>
  one('SELECT displayName FROM profiles WHERE name=?', id)?.displayName ?? ''
function setName(id, label) {
  if (!label) return run('DELETE FROM profiles WHERE name=?', id)
  run(
    'INSERT INTO profiles(name,displayName) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET displayName=excluded.displayName',
    id,
    label,
  )
}
if (!one('SELECT name FROM users LIMIT 1')) {
  const name = login.shape.name.parse(process.env.ADMIN_USER || 'admin')
  const initial =
    process.env.ADMIN_HASH ||
    cred(
      login.shape.password.parse(
        process.env.ADMIN_PASSWORD ||
          (process.env.ADMIN_PASSWORD_FILE &&
            readFileSync(process.env.ADMIN_PASSWORD_FILE, 'utf8').trim()),
      ),
    )
  check(/^[\w-]+\.[a-f0-9]{128}$/.test(initial))
  run('INSERT INTO users VALUES (?,?,1)', name, initial)
}
function issue(name, kind) {
  const token = secret()
  run(
    "DELETE FROM tokens WHERE expiry<? OR (kind='mcp' AND name=? AND kind=?)",
    Date.now(),
    name,
    kind,
  )
  run(
    'INSERT INTO tokens VALUES (?,?,?,?)',
    hash(token),
    name,
    kind,
    Date.now() + (kind === 'web' ? 7 : 365) * 86400000,
  )
  return { token }
}
let attempts = 0
setInterval(() => (attempts = 0), 60000).unref()
function verifyPassword(body) {
  check(++attempts <= 60, 429, '잠시 후 다시 시도하세요.')
  const { name, password } = login.parse(body)
  const u = one('SELECT * FROM users WHERE name=?', name)
  const compare = cred(password, u?.password.split('.')[0])
  check(
    u && timingSafeEqual(Buffer.from(compare), Buffer.from(u.password)),
    401,
    '아이디 또는 비밀번호를 확인하세요.',
  )
  return name
}
function signIn(body) {
  return issue(verifyPassword(body), 'web')
}
// Stream a transactionally consistent copy. The server never serves the data
// directory, and the browser doesn't get a reusable download URL.
let exporting = false
async function exportDatabase(user, body, res) {
  check(user.kind === 'web' && user.admin, 403)
  check(!exporting, 409, '이미 데이터베이스를 복제 중입니다.')
  verifyPassword({ name: user.name, password: body.password })
  exporting = true
  let folder
  try {
    folder = mkdtempSync(resolve(tmpdir(), 'wikigent-'))
    const path = resolve(folder, 'wikigent.sqlite')
    await backup(db, path, {
      rate: 256,
      progress: () => {
        if (res.destroyed) throw Error('Download cancelled')
      },
    })
    check(
      one(
        'SELECT 1 FROM tokens WHERE hash=? AND expiry>?',
        user.hash,
        Date.now(),
      ),
      401,
    )
    res.setHeader('Content-Type', 'application/octet-stream')
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="wikigent.sqlite"',
    )
    res.setHeader('Content-Length', statSync(path).size)
    await pipeline(createReadStream(path), res)
  } finally {
    exporting = false
    if (folder) rmSync(folder, { force: true, recursive: true })
  }
}
const pathSchema = z
  .string()
  .min(1)
  .max(768)
  .refine(
    (p) =>
      !/[\\\x00-\x1f]/.test(p) &&
      p
        .split('/')
        .every(
          (x) =>
            x &&
            x !== '.' &&
            x !== '..' &&
            !/^\.(env($|\.)|git$|ssh$)/i.test(x),
        ),
  )
const titleSchema = z.string().trim().min(1).max(200)
const version = z.number().int().positive()
const changes = z
  .object({
    request: z
      .string()
      .regex(/^[0-9a-f]{32}$/)
      .optional(),
    revision: version.optional(),
    parent: z.string().uuid().nullable().optional(),
    visibility: visibility.optional(),
    title: titleSchema.optional(),
    kind: z.enum(['md', 'html', 'board']).optional(),
    entry: pathSchema.optional(),
    files: z
      .array(z.object({ path: pathSchema, base64: z.string().base64() }))
      .max(3000)
      .default([]),
    remove: z.array(pathSchema).max(3000).default([]),
  })
  .strict()
const reviews = review({
  db,
  profiles,
  nameFor,
  one,
  all,
  run,
  transaction,
  check,
  hash,
  getDoc,
  save,
})
const collab = boards({
  one,
  profiles,
  nameFor,
  run,
  transaction,
  check,
  hash,
  titleSchema,
})
const vaultRoute = vault({
  db,
  all,
  one,
  run,
  hash,
  transaction,
  check,
  getDoc,
  place,
  describe,
  pathSchema,
  reviews,
  revokeTickets,
})
// Signal removal of previously visible data on the next existing inbox
// poll. Do not send document identifiers to accounts that lost access.
let accessEpoch = randomUUID()
const secureKeys = credentials({ root, db, one, all, run, check, hash })
const fileIndex = documentIndex({ db, one, all, run })
const ai = assistant({
  fileIndex,
  db,
  one,
  all,
  run,
  check,
  getDoc,
  credentials: secureKeys,
  notify() {
    accessEpoch = randomUUID()
  },
})
const remote = remoteBackup({
  db,
  one,
  run,
  check,
  credentials: secureKeys,
  verifyPassword,
})
function revokeTickets(id) {
  ai.cancel(id)
  accessEpoch = randomUUID()
  for (const [key, ticket] of tickets) if (ticket.id === id) tickets.delete(key)
}
const fields =
  "id, owner, title, kind, visibility, entry, revision, modified, coalesce((SELECT displayName FROM profiles WHERE name=docs.owner),'') AS ownerDisplayName"
function getDoc(id, user) {
  const d = one('SELECT * FROM docs WHERE id=?', id)
  check(d && (!user || visible(d, user)), 404, '문서를 찾을 수 없습니다.')
  return d
}
const tickets = new Map()
setInterval(() => {
  for (const [key, t] of tickets) if (t.expiry < Date.now()) tickets.delete(key)
}, 600000).unref()
function tagged(d) {
  const { labels, ...doc } = d
  return { ...doc, tags: JSON.parse(labels || '[]') }
}
function describe(d, user) {
  check(user ? visible(d, user) : d.visibility === 'team' && !!d.share, 404)
  const { share, ...info } = d
  if (user)
    info.tags = JSON.parse(
      one('SELECT labels FROM doc_tags WHERE doc=?', d.id)?.labels || '[]',
    )
  if (user)
    info.parent =
      one(
        "SELECT parent FROM outline JOIN docs ON docs.id=outline.parent WHERE doc=? AND (visibility='team' OR owner=?)",
        d.id,
        viewer(user),
      )?.parent ?? null
  if (d.kind === 'sealed') {
    check(
      user?.kind === 'web',
      403,
      '암호화 문서는 브라우저에서만 열 수 있습니다.',
    )
    return { ...info, ownerDisplayName: nameFor(d.owner), files: [] }
  }
  let key = share
  if (user) {
    info.ownerDisplayName = nameFor(d.owner)
    key = secret()
    tickets.set(key, {
      id: d.id,
      expiry: Date.now() + 86400000,
      hash: user.hash,
    })
  }
  const files = all(
    'SELECT path,length(content) AS size FROM files WHERE doc=? ORDER BY path',
    d.id,
  )
  return {
    ...info,
    files,
    base: '/site/' + key + '/',
    share: user?.kind === 'web' && user.name === d.owner ? share : undefined,
  }
}
function save(d, input, user, onSaved) {
  const patch = changes.parse(input)
  check(!d || patch.visibility === undefined)
  if (patch.visibility === 'private') check(user.kind === 'web', 403)
  if (!d && patch.kind === 'board') {
    check(!patch.files.length && !patch.remove.length && !patch.entry)
    patch.entry = 'board.excalidraw'
    patch.files = [
      {
        path: patch.entry,
        base64: Buffer.from(JSON.stringify(emptyScene())).toString('base64'),
      },
    ]
  }
  const { kind, entry, title } = d ? { ...d, ...patch } : patch
  check(
    kind &&
      title &&
      entry &&
      (kind === 'board'
        ? /^board\.excalidraw$/
        : kind === 'md'
          ? /\.(md|markdown)$/i
          : /\.html?$/i
      ).test(entry),
    400,
    '시작 파일의 확장자를 확인하세요.',
  )
  const id = d?.id || randomUUID()
  transaction(() => {
    reviews.baseline(d)
    if (d)
      run(
        'UPDATE docs SET title=?,entry=?,modified=?,revision=revision+1 WHERE id=?',
        title,
        entry,
        Date.now(),
        id,
      )
    else
      run(
        'INSERT INTO docs(id,owner,title,kind,entry,revision,modified,share,visibility) VALUES(?,?,?,?,?,1,?,NULL,?)',
        id,
        user.name,
        title,
        kind,
        entry,
        Date.now(),
        patch.visibility ?? 'team',
      )
    if (patch.parent !== undefined) place(user, id, patch.parent)
    for (const p of patch.remove) {
      run('DELETE FROM ai_watch WHERE doc=? AND path=?', id, p)
      run('DELETE FROM files WHERE doc=? AND path=?', id, p)
    }
    for (const f of patch.files)
      run(
        'INSERT INTO files VALUES(?,?,?) ON CONFLICT(doc,path) DO UPDATE SET content=excluded.content WHERE files.content IS NOT excluded.content',
        id,
        f.path,
        kind === 'md' && /\.(md|markdown)$/i.test(f.path)
          ? stripPrivate(Buffer.from(f.base64, 'base64'), check)
          : Buffer.from(f.base64, 'base64'),
      )
    const counts = one(
      'SELECT count(*) AS n,sum(length(content)) AS bytes FROM files WHERE doc=?',
      id,
    )
    check(
      counts.n <= 3000 && counts.bytes <= 128 * 1024 * 1024,
      413,
      '문서당 최대 128 MiB, 3,000개 파일까지 가능합니다.',
    )
    check(
      one('SELECT 1 FROM files WHERE doc=? AND path=?', id, entry),
      400,
      '시작 파일이 필요합니다.',
    )
    if (kind === 'md') {
      onSaved?.()
      reviews.refreshSource(id)
      reviews.snapshot(
        getDoc(id),
        user.kind,
        patch.files.map((f) => f.path),
      )
    }
    if (patch.request)
      run(
        'INSERT INTO save_receipts SELECT ?,id,revision,? FROM docs WHERE id=? ON CONFLICT(doc,created) DO UPDATE SET request=excluded.request,revision=excluded.revision',
        patch.request,
        d ? 0 : 1,
        id,
      )
  })
  return describe(getDoc(id), user)
}
// Parents organize the library only. Sharing and ownership never propagate to children.
function place(user, id, parent, before = null) {
  if (parent !== null) getDoc(parent, user)
  if (before !== null) getDoc(before, user)
  const ancestors = new Set([id])
  for (
    let cursor = parent;
    cursor;
    cursor = one('SELECT parent FROM outline WHERE doc=?', cursor)?.parent
  ) {
    check(!ancestors.has(cursor), 400, '하위 문서 안으로 이동할 수 없습니다.')
    ancestors.add(cursor)
  }
  const siblings = all(
    'SELECT id FROM docs LEFT JOIN outline ON outline.doc=docs.id WHERE parent IS ? AND id<>? ORDER BY coalesce(ordering,-modified),id',
    parent,
    id,
  ).map((r) => r.id)
  const index = before === null ? siblings.length : siblings.indexOf(before)
  check(index >= 0, 409, '문서 목록을 새로고침하세요.')
  siblings.splice(index, 0, id)
  const set = db.prepare(
    'INSERT INTO outline(doc,parent,ordering) VALUES(?,?,?) ON CONFLICT(doc) DO UPDATE SET parent=excluded.parent,ordering=excluded.ordering',
  )
  siblings.forEach((item, i) => set.run(item, parent, i))
}
async function api(path, method, body, token, res) {
  if (path === 'login' && method === 'POST') return signIn(body)
  if (path.startsWith('public/') && method === 'GET') {
    const d = one('SELECT * FROM docs WHERE share=?', path.slice(7))
    check(d, 404, '공유 링크가 유효하지 않습니다.')
    return describe(d)
  }
  const user = one(
    'SELECT name,admin,kind,hash FROM tokens JOIN users USING(name) WHERE hash=? AND expiry>?',
    hash(token),
    Date.now(),
  )
  check(user, 401, '로그인이 필요합니다.')
  const { name, admin, kind } = user
  if (path.startsWith('ai/')) return ai.route(path, user, method, body, res)
  if (path.startsWith('admin/s3')) return remote.route(path, user, method, body)
  if (path === 'admin/backup' && method === 'POST')
    return exportDatabase(user, body, res)
  if (path === 'me' && method === 'GET')
    return { name, admin, displayName: nameFor(name), accessEpoch }
  if (path === 'profiles' && method === 'GET' && kind === 'web')
    return profiles()
  if (method === 'POST' && kind === 'web') {
    if (/^collab\/[0-9a-f-]{36}$/.test(path))
      return collab.http(path.slice(7), user, body)
    if (path === 'logout') {
      run('DELETE FROM tokens WHERE hash=?', user.hash)
      collab.revoke()
      return {}
    }
    if (path === 'users' && admin) {
      const member = login
        .extend({ displayName: displayName.optional() })
        .parse(body)
      check(
        !one('SELECT name FROM users WHERE name=?', member.name),
        409,
        '이미 있는 아이디입니다.',
      )
      const password = cred(member.password)
      transaction(() => {
        run('INSERT INTO users VALUES (?,?,0)', member.name, password)
        if (member.displayName) setName(member.name, member.displayName)
      })
      return {}
    }
    if (path === 'profile') {
      const { name: id = name, displayName } = profile.parse(body)
      check(id === name || admin, 403)
      check(one('SELECT 1 FROM users WHERE name=?', id), 404)
      setName(id, displayName)
      collab.rename(id, displayName)
      return { name: id, displayName }
    }
    if (path === 'password') {
      const { password } = login.parse({ name, password: body.password })
      run('UPDATE users SET password=? WHERE name=?', cred(password), name)
      run('DELETE FROM tokens WHERE name=?', name)
      collab.revoke()
      return issue(name, 'web')
    }
    if (path === 'token') return issue(name, 'mcp')
    if (path === 'revoke') {
      run("DELETE FROM tokens WHERE name=? AND kind='mcp'", name)
      return {}
    }
  }
  if (path === 'vault' || path.startsWith('vault/'))
    return vaultRoute(path, method, body, user)
  if (method === 'POST' && path === 'tags') {
    check(kind === 'web', 403)
    const x = z
      .object({
        id: z.string().uuid(),
        revision: version,
        tags: z.array(z.string().regex(/^[^\s,#＃\p{C}]{1,40}$/u)).max(20),
      })
      .strict()
      .parse(body)
    const d = getDoc(x.id, user)
    check(d.owner === name && d.kind !== 'board', 403)
    check(
      d.revision === x.revision,
      409,
      '문서가 변경됐습니다. 새로고침 후 다시 시도하세요.',
    )
    const tags = parseTags(x.tags.join(' '))
    transaction(() => {
      run(
        'INSERT OR REPLACE INTO doc_tags VALUES (?,?)',
        d.id,
        JSON.stringify(tags),
      )
      run(
        'UPDATE docs SET revision=revision+1,modified=? WHERE id=?',
        Date.now(),
        d.id,
      )
    })
    return describe(getDoc(d.id), user)
  }
  if (method === 'POST' && path === 'find') {
    const term = fold(z.string().trim().min(1).max(240).parse(body.query))
    const tags = byTag(term, body.tags === true)
    const terms = tags && parseTags(term)
    if (!tags) {
      await fileIndex.ready()
      check(
        one(
          'SELECT 1 FROM tokens WHERE hash=? AND expiry>?',
          user.hash,
          Date.now(),
        ),
        401,
      )
    }
    const results = []
    const files = db.prepare(
      `SELECT f.path,CASE WHEN t.doc IS NOT NULL THEN CAST(t.body AS BLOB)
          WHEN instr(substr(f.content,1,4096),x'00')=0 THEN f.content END AS content,
          a.parts FROM files f LEFT JOIN file_text t ON t.doc=f.doc AND t.path=f.path
          LEFT JOIN ai_sources a ON a.doc=f.doc AND a.path=f.path
          WHERE f.doc=? ORDER BY f.path`,
    )
    for (const row of all(
      "SELECT id,title,owner,kind,visibility,revision,displayName AS ownerDisplayName,labels FROM docs LEFT JOIN profiles ON profiles.name=docs.owner LEFT JOIN doc_tags ON doc_tags.doc=docs.id WHERE visibility='team' OR owner=? ORDER BY modified DESC",
      viewer(user),
    )) {
      const d = tagged(row)
      if (tags) {
        if (matchesTags(d, terms)) results.push(d)
        continue
      }
      const hits = []
      if (d.kind !== 'sealed')
        for (const file of files.iterate(d.id)) {
          let hit = fileHit(file.path, file.content ?? new Uint8Array(), term)
          if (
            !hit?.snippet &&
            file.parts &&
            d.visibility === 'team' &&
            kind === 'web'
          ) {
            const derived = JSON.parse(file.parts)
              .map((p) => p.text)
              .join('\n')
            const match = fileHit(file.path, Buffer.from(derived), term)
            if (match?.snippet) hit = { ...match, analysis: true }
          }
          if (hit) hits.push(hit)
          if (hits.length >= (body.details ? 50 : 1)) break
        }
      if (hits.length || byTitle(d, term)) results.push({ ...d, hits })
    }
    return body.details ? results : results.map((r) => r.id)
  }
  if (method === 'POST' && path === 'star') {
    const x = z
      .object({ id: z.string().uuid(), enabled: z.boolean() })
      .parse(body)
    getDoc(x.id, user)
    run(
      x.enabled
        ? 'INSERT OR IGNORE INTO stars VALUES(?,?)'
        : 'DELETE FROM stars WHERE name=? AND doc=?',
      name,
      x.id,
    )
    return {}
  }
  if (method === 'POST' && path === 'move') {
    const x = z
      .object({
        id: z.string().uuid(),
        parent: z.string().uuid().nullable(),
        before: z.string().uuid().nullable(),
        revision: version,
      })
      .parse(body)
    const item = getDoc(x.id, user)
    check(item.owner === name, 403, '작성자만 변경할 수 있습니다.')
    check(item.revision === x.revision, 409, '문서 목록을 새로고침하세요.')
    transaction(() => {
      place(user, x.id, x.parent, x.before)
      run('UPDATE docs SET revision=revision+1 WHERE id=?', x.id)
    })
    return {}
  }
  if (path === 'notifications')
    return { ...reviews.inbox(user, method, body), accessEpoch }
  if (path === 'mentions' && method === 'GET' && kind === 'web')
    return reviews.members()
  const reviewRoute =
    /^review\/([a-f0-9-]+)\/(comments|versions|source|feedback)(?:\/(\d+))?$/.exec(
      path,
    )
  if (reviewRoute) return reviews.route(reviewRoute, user, method, body)
  const boardRoute = /^boards\/([a-f0-9-]+)\/settings$/.exec(path)
  if (boardRoute && ['GET', 'POST'].includes(method))
    return collab.settings(boardRoute[1], user, method === 'POST' ? body : null)
  // A client may lose the response after commit. Accept a replay only for
  // the same writer, target and still-current version, including the first POST.
  if (
    body?.request &&
    ((method === 'POST' && path === 'docs') ||
      (method === 'PUT' && /^docs\/[a-f0-9-]+$/.test(path)))
  ) {
    check(kind === 'web' && typeof body.request === 'string')
    const prior = one(
      'SELECT * FROM save_receipts WHERE request=?',
      body.request,
    )
    if (prior) {
      const doc = getDoc(prior.doc, user)
      check(
        doc.owner === name &&
          (prior.created
            ? path === 'docs'
            : path === 'docs/' + doc.id &&
              body.revision === prior.revision - 1),
        409,
      )
      check(
        doc.revision === prior.revision,
        409,
        '최신 버전이 변경됐습니다. 내보내기로 초안을 보관한 뒤 다시 여세요.',
      )
      return describe(doc, user)
    }
  }
  if (path === 'docs') {
    if (method === 'GET')
      return all(
        'SELECT ' +
          fields +
          `,(SELECT labels FROM doc_tags WHERE doc=docs.id) AS labels,
          (SELECT p.id FROM docs p WHERE p.id=outline.parent AND (p.visibility='team' OR p.owner=?)) AS parent,
          coalesce(ordering,-modified) AS position,exists(SELECT 1 FROM stars WHERE stars.name=? AND stars.doc=docs.id) AS starred
          FROM docs LEFT JOIN outline ON outline.doc=docs.id WHERE visibility='team' OR owner=? ORDER BY modified DESC,id`,
        viewer(user),
        name,
        viewer(user),
      ).map(tagged)
    if (method === 'POST') return save(null, body, user)
  }
  const match = /^docs\/([a-f0-9-]+)(\/(?:share|visibility))?$/.exec(path)
  check(match, 404)
  const d = getDoc(match[1], user)
  if (method === 'GET' && !match[2]) return describe(d, user)
  check(d.owner === name, 403, '작성자만 변경할 수 있습니다.')
  check(
    body.revision === d.revision,
    409,
    '최신 버전이 변경됐습니다. 내보내기로 초안을 보관한 뒤 다시 여세요.',
  )
  if (match[2] === '/visibility' && method === 'POST') {
    check(kind === 'web', 403)
    const next = visibility.parse(body.visibility)
    if (next !== d.visibility) {
      transaction(() => {
        run(
          'UPDATE docs SET visibility=?,share=NULL,revision=revision+1,modified=? WHERE id=?',
          next,
          Date.now(),
          d.id,
        )
        if (next === 'private') {
          run(
            'DELETE FROM md_notifications WHERE comment IN (SELECT id FROM md_comments WHERE doc=?) AND recipient<>?',
            d.id,
            name,
          )
          run('DELETE FROM stars WHERE doc=? AND name<>?', d.id, name)
        }
      })
      revokeTickets(d.id)
      if (d.kind === 'board') collab.revoke()
    }
    return describe(getDoc(d.id), user)
  }
  if (d.kind === 'sealed')
    check(
      kind === 'web' && method === 'DELETE' && !match[2],
      403,
      '암호화 문서는 브라우저에서만 열 수 있습니다.',
    )
  if (d.kind === 'board')
    check(
      method === 'DELETE' && !match[2],
      403,
      '화이트보드는 위키에서 관리하세요.',
    )
  if (match[2] === '/share' && method === 'POST' && kind === 'web') {
    check(d.visibility === 'team', 403)
    const share = body.enabled === true ? secret() : null
    run('UPDATE docs SET share=?,revision=revision+1 WHERE id=?', share, d.id)
    return describe(getDoc(d.id), user)
  }
  if (method === 'DELETE' && !match[2]) {
    revokeTickets(d.id)
    run('DELETE FROM docs WHERE id=?', d.id)
    if (d.kind === 'board') collab.remove(d.id)
    return {}
  }
  if (method === 'PUT' && !match[2]) {
    check(!body.kind || body.kind === d.kind)
    return save(d, body, user)
  }
  check(false, 405)
}
function sendFile(res, path, data, range) {
  res.setHeader(
    'Content-Type',
    mime.contentType(posix.basename(path)) || 'application/octet-stream',
  )
  res.setHeader('Accept-Ranges', 'bytes')
  const r = /^bytes=(\d+)-(\d*)$/.exec(range || '')
  if (r) {
    const start = Number(r[1]),
      end = Math.min(r[2] ? Number(r[2]) : Infinity, data.length - 1)
    check(start <= end, 416)
    res.statusCode = 206
    res.setHeader('Content-Range', `bytes ${start}-${end}/${data.length}`)
    data = data.subarray(start, end + 1)
  }
  res.setHeader('Content-Length', data.length)
  res.end(data)
}
function serveSite(req, res, path, raw) {
  const [, , key, ...parts] = path.split('/')
  const t = tickets.get(key)
  const d =
    t &&
    t.expiry > Date.now() &&
    one('SELECT 1 FROM tokens WHERE hash=? AND expiry>?', t.hash, Date.now())
      ? one(
          "SELECT id,kind FROM docs WHERE id=? AND (visibility='team' OR owner=(SELECT name FROM tokens WHERE hash=? AND kind='web'))",
          t.id,
          t.hash,
        )
      : one("SELECT id,kind FROM docs WHERE share=? AND visibility='team'", key)
  check(d && d.kind !== 'sealed', 404)
  let file = parts.join('/')
  if (!file || file.endsWith('/')) file += 'index.html'
  const f = one('SELECT content FROM files WHERE doc=? AND path=?', d.id, file)
  check(f, 404, '파일을 찾을 수 없습니다.')
  // Every type is sandboxed, including SVG and direct visits. No ambient API credentials.
  res.setHeader(
    'Content-Security-Policy',
    "sandbox allow-scripts allow-modals; frame-ancestors 'self'; object-src 'none'; worker-src 'none'",
  )
  res.setHeader('Access-Control-Allow-Origin', '*')
  if (raw) {
    res.setHeader('Content-Disposition', 'attachment')
  }
  const data =
    !raw && /\.(?:html?|css)$/i.test(file)
      ? Buffer.from(
          mount(
            Buffer.from(f.content).toString('utf8'),
            file,
            '/site/' + key + '/',
          ),
        )
      : f.content
  sendFile(res, file, data, req.headers.range)
}
async function read(req, limit) {
  const chunks = []
  let size = 0
  for await (const c of req) {
    size += c.length
    check(size < limit, 413, '요청이 너무 큽니다.')
    chunks.push(c)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString() || '{}') || {}
  } catch {
    check(false)
  }
}
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost')
    let path
    try {
      path = decodeURIComponent(u.pathname)
    } catch {
      check(false)
    }
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    if (path.startsWith('/api/')) {
      const upload =
        (path.startsWith('/api/docs') ||
          /^\/api\/vault(?:\/[a-f0-9-]+(?:\/decrypt)?)?$/.test(path)) &&
        ['POST', 'PUT'].includes(req.method)
      const discussion =
        path.startsWith('/api/review/') ||
        path.startsWith('/api/ai/') ||
        path.startsWith('/api/admin/s3')
      // Up to 3,000 ciphertext UUIDs can be requested for one version.
      const vaultRead = /^\/api\/vault\/[a-f0-9-]+\/read$/.test(path)
      const sync = path.startsWith('/api/collab/') && req.method === 'POST'
      if (upload || sync)
        check(
          one(
            'SELECT 1 FROM tokens WHERE hash=? AND expiry>?',
            hash(req.headers.authorization?.replace(/^Bearer /, '') || ''),
            Date.now(),
          ),
          401,
          '로그인이 필요합니다.',
        )
      const body =
        req.method === 'GET'
          ? {}
          : await read(
              req,
              upload
                ? 180 * 1024 * 1024
                : sync
                  ? 33 * 1024 * 1024
                  : vaultRead
                    ? 128 * 1024
                    : discussion
                      ? 65536
                      : 8192,
            )
      const value = await api(
        path.slice(5),
        req.method,
        body,
        req.headers.authorization?.replace(/^Bearer /, '') || '',
        res,
      )
      if (
        ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
        /^\/api\/(?:docs|review|vault)(?:\/|$)/.test(path)
      )
        fileIndex.schedule()
      if (res.writableEnded || res.destroyed) return
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      return res.end(JSON.stringify(value))
    }
    check(['GET', 'HEAD'].includes(req.method), 405)
    if (path.startsWith('/site/'))
      return serveSite(req, res, path, u.searchParams.has('raw'))
    // Opaque sandbox origins do not match 'self' in WebKit.
    const host = req.headers.host
    check(/^[a-zA-Z0-9.\[\]:-]+$/.test(host))
    const local = (prefix) =>
      ['http', 'https']
        .map((protocol) => protocol + '://' + host + prefix)
        .join(' ')
    if (path.startsWith('/draw/') && !path.includes('..')) {
      if (path.endsWith('/')) path += 'index.html'
      check(existsSync('dist' + path), 404)
      res.setHeader(
        'Content-Security-Policy',
        `sandbox allow-scripts allow-modals; frame-ancestors 'self'; default-src ${local('/draw/')} data: blob:; script-src ${local('/draw/')} 'unsafe-inline' 'unsafe-eval'; style-src ${local('/draw/')} 'unsafe-inline'; object-src 'none'`,
      )
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Cache-Control', 'public, max-age=3600')
      return sendFile(res, path, readFileSync('dist' + path))
    }
    if (path === '/diagram.html') {
      res.setHeader(
        'Content-Security-Policy',
        `sandbox allow-scripts; frame-ancestors 'self'; default-src 'none'; script-src ${local('/mermaid.js')} ${local('/hand.js')} 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:`,
      )
      return sendFile(res, path, readFileSync('dist' + path))
    }
    if (path === '/board/index.html') {
      res.setHeader('X-Frame-Options', 'SAMEORIGIN')
      res.setHeader(
        'Content-Security-Policy',
        "frame-ancestors 'self'; object-src 'none'; base-uri 'none'; connect-src 'self' data: blob:; font-src 'self' data:; img-src 'self' data: blob:; frame-src 'none'",
      )
      return sendFile(res, path, readFileSync('dist' + path))
    }
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader(
      'Content-Security-Policy',
      "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
    )
    if (path === '/' || /^\/(s|d)\/[\w-]+$/.test(path)) path = '/index.html'
    check(
      !path.includes('..') && !path.endsWith('/') && existsSync('dist' + path),
      404,
    )
    sendFile(res, path, readFileSync('dist' + path))
  } catch (e) {
    if (res.headersSent || res.destroyed) return res.destroy()
    if (!e.status && !(e instanceof z.ZodError)) console.error(e.code || e.name)
    res.statusCode = e.status || (e instanceof z.ZodError ? 400 : 500)
    res.setHeader('Content-Type', 'application/json')
    res.end(
      JSON.stringify({
        error: e.status
          ? e.message
          : e instanceof z.ZodError
            ? '아이디, 비밀번호 또는 파일 형식을 확인하세요.'
            : '서버 오류',
      }),
    )
  }
}).listen(
  Number(process.env.PORT || 18740),
  process.env.HOST || '127.0.0.1',
  () => console.log('Wikigent ready'),
)

collab.attach(server)
process.once('SIGTERM', () => {
  remote.stop()
  collab.close()
  server.close(() => {
    db.close()
    process.exit(0)
  })
  // An unused speculative HTTP connection can keep close() pending forever.
  setTimeout(() => server.closeAllConnections(), 1500).unref()
})
