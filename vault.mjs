import { z } from 'zod'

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
const create = initialize
  .omit({ revision: true })
  .extend({ id: uuid, parent: uuid.nullable().optional() })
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
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS vaults (
    doc TEXT PRIMARY KEY REFERENCES docs ON DELETE CASCADE, salt TEXT NOT NULL,
    wrapped TEXT NOT NULL, manifest TEXT NOT NULL, request TEXT UNIQUE NOT NULL,
    revision INTEGER NOT NULL)`)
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
    const match = /^vault(?:\/([a-f0-9-]+)(?:\/(prepare|read))?)?$/.exec(path)
    check(match, 404)
    const [, id, op] = match
    const d = id && getDoc(id)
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
          "INSERT INTO docs VALUES(?,?,?,'sealed','',1,?,NULL)",
          target,
          user.name,
          x.title,
          Date.now(),
        )
        if (x.parent !== undefined) place(target, x.parent)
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
    if (d && first) db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    return describe(getDoc(target), user)
  }
}
