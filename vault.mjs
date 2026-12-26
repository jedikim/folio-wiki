import { z } from 'zod'
import { stripPrivate } from './cc.mjs'

// The server never has a document key. A vault contains an opaque index and
// immutable, randomly named ciphertexts shared by its encrypted versions.
const uuid = z.string().uuid()
const packet = z.string().min(40).base64()
const update = z
  .object({
    request: uuid,
    revision: z.number().int().positive(),
    title: z.string().trim().min(1).max(200),
    index: packet,
    blobs: z.array(z.tuple([uuid, packet])).max(30000),
  })
  .strict()
const initialize = update.extend({
  format: z.literal(1),
  salt: z.string().length(24).base64(),
  wrapped: z.string().length(80).base64(),
})
const create = initialize.omit({ revision: true }).extend({
  id: uuid,
  parent: uuid.nullable().optional(),
  visibility: z.enum(['private', 'team']).default('team'),
})
const convert = initialize.extend({ stamp: z.string().regex(/^[a-f0-9]{64}$/) })
const unavailable = '암호화 문서는 브라우저에서만 열 수 있습니다.'
const changed = '문서가 변경됐습니다. 새로고침 후 다시 시도하세요.'

export function vault({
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
  reviews,
  pathSchema,
  revokeTickets,
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS vaults (
    doc TEXT PRIMARY KEY REFERENCES docs ON DELETE CASCADE, salt TEXT NOT NULL,
    wrapped TEXT NOT NULL, manifest TEXT NOT NULL, request TEXT UNIQUE NOT NULL,
    revision INTEGER NOT NULL)`)
  // A digest of the original discussion lets us verify authorship on return
  // without leaving the comments themselves in the plaintext database.
  db.exec(`CREATE TABLE IF NOT EXISTS vault_discussions (
    doc TEXT PRIMARY KEY REFERENCES vaults(doc) ON DELETE CASCADE,
    stamp TEXT NOT NULL)`)
  const positive = z.number().int().positive()
  const version = z
    .object({
      revision: positive,
      modified: positive,
      title: z.string().trim().min(1).max(200),
      entry: pathSchema,
      files: z
        .array(z.tuple([pathSchema, uuid]))
        .min(1)
        .max(3000),
    })
    .strict()
  const note = z
    .object({
      id: uuid,
      doc: uuid,
      parent: uuid.nullable(),
      author: z.string().max(32),
      message: z.string().max(4000),
      anchor: z.string().nullable(),
      revision: positive,
      created: positive,
      edited: positive.nullable(),
      resolved: z.string().max(32).nullable(),
    })
    .strict()
  const plaintext = z
    .object({
      revision: positive,
      versions: z.array(version).min(1),
      blobs: z
        .array(z.tuple([uuid, z.string().base64()]))
        .min(1)
        .max(100000),
      comments: z.array(note),
    })
    .strict()
  function restoreDiscussion(d, rows) {
    const proof = one('SELECT stamp FROM vault_discussions WHERE doc=?', d.id)
    if (proof) check(proof.stamp === hash(JSON.stringify(rows)), 409, changed)
    const depths = new Map()
    for (const row of rows) {
      const depth = row.parent ? depths.get(row.parent) + 1 : 1
      check(
        row.doc === d.id &&
          depth <= 20 &&
          !depths.has(row.id) &&
          row.revision <= d.revision,
      )
      depths.set(row.id, depth)
      if (row.anchor) {
        let data
        try {
          data = JSON.parse(row.anchor)
        } catch {
          check(false)
        }
        reviews.anchor.parse(data)
      }
      // Pre-upgrade archives have no server proof. Never let client-supplied
      // records impersonate a teammate, attach to other threads or send alerts.
      const message =
        !proof && row.message
          ? '[Imported · ' + row.author + '] ' + row.message
          : row.message
      run(
        'INSERT INTO md_comments VALUES(?,?,?,?,?,?,?,?,?,?)',
        row.id,
        d.id,
        row.parent,
        proof ? row.author : d.owner,
        message,
        row.anchor,
        row.revision,
        row.created,
        row.edited,
        proof ? row.resolved : null,
      )
    }
  }
  function decrypt(d, body, user) {
    check(d.owner === user.name, 403)
    check(d.kind === 'sealed' && body.revision === d.revision, 409, changed)
    const x = plaintext.parse(body)
    const last = x.versions.at(-1)
    const kind = /\.html?$/i.test(last.entry) ? 'html' : 'md'
    const entryPattern = kind === 'html' ? /\.html?$/i : /\.(md|markdown)$/i
    if (kind === 'html') check(!x.comments.length)
    const sealed = one('SELECT revision FROM vaults WHERE doc=?', d.id)
    check(
      last.revision === sealed.revision && last.title === d.title,
      409,
      changed,
    )
    const blobs = new Map()
    let bytes = 0
    for (const [key, base64] of x.blobs) {
      const file = Buffer.from(base64, 'base64')
      bytes += file.length
      check(
        bytes <= 128 * 1024 * 1024,
        413,
        '버전과 첨부파일을 포함한 암호화 용량을 초과했습니다.',
      )
      check(!blobs.has(key))
      blobs.set(key, { file, digest: hash(file) })
    }
    const stored = all(
      'SELECT path,length(content) AS size FROM files WHERE doc=?',
      d.id,
    )
    // GCM packets contain the 12-byte nonce and 16-byte tag as well.
    check(
      stored.length === blobs.size &&
        stored.every(
          ({ path, size }) => blobs.get(path)?.file.length === size - 28,
        ),
      409,
      changed,
    )
    transaction(() => {
      let previous = 0
      const referenced = new Set()
      for (const v of x.versions) {
        check(v.revision > previous && entryPattern.test(v.entry))
        previous = v.revision
        run(
          'INSERT INTO md_versions VALUES (?,?,?,?,?,?,?,NULL)',
          d.id,
          v.revision,
          v.title,
          v.entry,
          d.owner,
          'web',
          v.modified,
        )
        const paths = new Set()
        let total = 0
        for (const [path, key] of v.files) {
          const blob = blobs.get(key)
          check(blob && !paths.has(path))
          paths.add(path)
          total += blob.file.length
          check(total <= 128 * 1024 * 1024, 413)
          if (
            kind === 'md' &&
            /\.(md|markdown)$/i.test(path) &&
            !blob.checked
          ) {
            check(stripPrivate(blob.file, check).equals(blob.file))
            blob.checked = true
          }
          if (!referenced.has(key)) {
            referenced.add(key)
            run(
              'INSERT OR IGNORE INTO md_blobs VALUES(?,?,?)',
              d.id,
              blob.digest,
              blob.file,
            )
          }
          run(
            'INSERT INTO md_files VALUES(?,?,?,?)',
            d.id,
            v.revision,
            path,
            blob.digest,
          )
        }
        check(paths.has(v.entry))
      }
      check(referenced.size === blobs.size)
      restoreDiscussion(d, x.comments)
      run('DELETE FROM files WHERE doc=?', d.id)
      run(
        `INSERT INTO files SELECT f.doc,f.path,b.content FROM md_files f JOIN md_blobs b
        ON f.doc=b.doc AND f.digest=b.digest WHERE f.doc=? AND f.revision=?`,
        d.id,
        last.revision,
      )
      run(
        'UPDATE docs SET kind=?, entry=?, revision=revision+1, modified=?, share=NULL WHERE id=?',
        kind,
        last.entry,
        Date.now(),
        d.id,
      )
      reviews.snapshot(getDoc(d.id), 'web', [])
      if (kind === 'md') reviews.refreshSource(d.id)
      run('DELETE FROM vaults WHERE doc=?', d.id)
    })
    revokeTickets(d.id)
    return describe(getDoc(d.id), user)
  }
  const comments = (id) =>
    all('SELECT * FROM md_comments WHERE doc=? ORDER BY created,rowid', id)
  // A conversion must include the latest discussion, including changes which
  // do not increment the document revision. Old versions may refer to files
  // that no longer exist in the live folder.
  function prepare(d) {
    const blobs = new Map()
    let total = 0
    function add(bytes) {
      const content = Buffer.from(bytes ?? [])
      const id = hash(content)
      if (!blobs.has(id)) {
        total += content.length
        check(
          total <= 128 * 1024 * 1024,
          413,
          '버전과 첨부파일을 포함한 암호화 용량을 초과했습니다.',
        )
        blobs.set(id, content.toString('base64'))
      }
      return id
    }
    const versions = all(
      'SELECT revision,title,entry,modified FROM md_versions WHERE doc=? AND revision<? ORDER BY revision',
      d.id,
      d.revision,
    )
    for (const item of versions) {
      item.files = all(
        'SELECT path,digest FROM md_files WHERE doc=? AND revision=?',
        d.id,
        item.revision,
      ).map(({ path, digest }) => {
        if (!blobs.has(digest)) {
          const row = one(
            'SELECT content FROM md_blobs WHERE doc=? AND digest=?',
            d.id,
            digest,
          )
          check(row && add(row.content) === digest, 409, changed)
        }
        return [path, digest]
      })
    }
    const files = all('SELECT path,content FROM files WHERE doc=?', d.id).map(
      ({ path, content }) => [path, add(content)],
    )
    versions.push({
      revision: d.revision,
      title: d.title,
      entry: d.entry,
      modified: d.modified,
      files,
    })
    const notes = comments(d.id)
    return {
      kind: d.kind,
      revision: d.revision,
      versions,
      comments: notes,
      stamp: hash(JSON.stringify(notes)),
      blobs: [...blobs],
    }
  }
  return function route(path, method, body, user) {
    check(user.kind === 'web', 403, unavailable)
    const match =
      /^vault(?:\/([a-f0-9-]+)(?:\/(prepare|read|decrypt))?)?$/.exec(path)
    check(match, 404)
    const [, id, op] = match
    const d = id && getDoc(id, user)
    if (op === 'decrypt' && method === 'POST') return decrypt(d, body, user)
    if (op === 'prepare' && method === 'GET') {
      check(d.owner === user.name && ['md', 'html'].includes(d.kind), 403)
      return prepare(d)
    }
    if (op === 'read' && method === 'POST') {
      check(d.kind === 'sealed', 404)
      const { ids } = z
        .object({ ids: z.array(uuid).max(3000) })
        .strict()
        .parse(body)
      check(new Set(ids).size === ids.length)
      let size = 0
      return ids.map((key) => {
        const row = one(
          'SELECT content FROM files WHERE doc=? AND path=?',
          id,
          key,
        )
        check(row, 404)
        size += row.content.length
        check(size <= 129 * 1024 * 1024, 413)
        return Buffer.from(row.content).toString('base64')
      })
    }
    if (d && !op && method === 'GET') {
      check(d.kind === 'sealed', 404)
      return one(
        'SELECT salt,wrapped,manifest AS "index",revision FROM vaults WHERE doc=?',
        id,
      )
    }
    check(!op && (method === 'POST' || (d && method === 'PUT')), 405)
    const first = method === 'POST'
    const x = (!d ? create : first ? convert : update).parse(body)
    const target = id ?? x.id
    if (d) check(d.owner === user.name, 403)
    // Retrying after a lost response must not duplicate an encrypted version.
    const receipt = one(
      'SELECT doc,revision FROM vaults WHERE request=?',
      x.request,
    )
    if (receipt) {
      const saved = getDoc(receipt.doc)
      check(
        saved.owner === user.name &&
          target === saved.id &&
          saved.revision === receipt.revision,
        409,
        changed,
      )
      return describe(saved, user)
    }
    if (d) {
      check(
        (first ? ['md', 'html'].includes(d.kind) : d.kind === 'sealed') &&
          d.revision === x.revision,
        409,
        changed,
      )
      if (first)
        check(hash(JSON.stringify(comments(id))) === x.stamp, 409, changed)
    } else check(!one('SELECT 1 FROM docs WHERE id=?', target), 409, changed)
    if (first)
      check(
        x.blobs.length &&
          Buffer.from(x.salt, 'base64').length === 16 &&
          Buffer.from(x.wrapped, 'base64').length === 60,
      )
    const rev = (d?.revision ?? 0) + 1
    transaction(() => {
      if (d && first) {
        for (const table of [
          'md_annotated',
          'md_comments',
          'md_versions',
          'md_blobs',
          'files',
          'save_receipts',
        ])
          run('DELETE FROM ' + table + ' WHERE doc=?', id)
      }
      if (d)
        run(
          "UPDATE docs SET title=?,kind='sealed',entry='',modified=?,revision=?,share=NULL WHERE id=?",
          x.title,
          Date.now(),
          rev,
          id,
        )
      else {
        run(
          "INSERT INTO docs(id,owner,title,kind,entry,revision,modified,share,visibility) VALUES(?,?,?,'sealed','',1,?,NULL,?)",
          target,
          user.name,
          x.title,
          Date.now(),
          x.visibility,
        )
        if (x.parent !== undefined) place(user, target, x.parent)
      }
      if (first)
        run(
          'INSERT INTO vaults VALUES(?,?,?,?,?,?)',
          target,
          x.salt,
          x.wrapped,
          x.index,
          x.request,
          rev,
        )
      else
        run(
          'UPDATE vaults SET manifest=?,request=?,revision=? WHERE doc=?',
          x.index,
          x.request,
          rev,
          id,
        )
      if (first)
        run(
          'INSERT INTO vault_discussions VALUES(?,?)',
          target,
          d ? x.stamp : hash('[]'),
        )
      for (const [key, data] of x.blobs) {
        const bytes = Buffer.from(data, 'base64')
        check(bytes.length >= 28)
        run('INSERT INTO files VALUES(?,?,?)', target, key, bytes)
      }
      const { n, size } = one(
        'SELECT count(*) AS n,sum(length(content)) AS size FROM files WHERE doc=?',
        target,
      )
      check(
        n <= 100000 && size + x.index.length <= 512 * 1024 * 1024,
        413,
        '버전과 첨부파일을 포함한 암호화 용량을 초과했습니다.',
      )
    })
    if (d && first) {
      revokeTickets(id)
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    }
    return describe(getDoc(target), user)
  }
}
