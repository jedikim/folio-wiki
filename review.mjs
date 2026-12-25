import { randomUUID } from 'node:crypto'
import { z } from 'zod'

// Review metadata never enters the document file namespace or public routes.
export function review({
  db,
  one,
  all,
  run,
  check,
  transaction,
  hash,
  getDoc,
}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS md_versions (
      doc TEXT REFERENCES docs ON DELETE CASCADE, revision INTEGER,
      title TEXT NOT NULL, entry TEXT NOT NULL, author TEXT NOT NULL,
      source TEXT NOT NULL, modified INTEGER, restored INTEGER,
      PRIMARY KEY(doc,revision)
    );
    CREATE TABLE IF NOT EXISTS md_blobs (
      doc TEXT REFERENCES docs ON DELETE CASCADE, digest TEXT, content BLOB NOT NULL,
      PRIMARY KEY(doc,digest)
    );
    CREATE TABLE IF NOT EXISTS md_files (
      doc TEXT, revision INTEGER, path TEXT, digest TEXT NOT NULL,
      PRIMARY KEY(doc,revision,path),
      FOREIGN KEY(doc,revision) REFERENCES md_versions ON DELETE CASCADE,
      FOREIGN KEY(doc,digest) REFERENCES md_blobs ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS md_comments (
      id TEXT PRIMARY KEY, doc TEXT NOT NULL REFERENCES docs ON DELETE CASCADE,
      parent TEXT REFERENCES md_comments ON DELETE CASCADE, author TEXT NOT NULL,
      message TEXT NOT NULL, anchor TEXT, revision INTEGER,
      created INTEGER, edited INTEGER, resolved TEXT
    );
    CREATE INDEX IF NOT EXISTS md_discussion ON md_comments(doc,created);
    CREATE INDEX IF NOT EXISTS md_replies ON md_comments(parent);
  `)
  const latest = (id) =>
    one('SELECT max(revision) AS rev FROM md_versions WHERE doc=?', id).rev
  // Called inside the same transaction as the live file updates. Reuse the
  // previous manifest for untouched paths, even for a multi-megabyte upload.
  function snapshot(d, source, changed = null, restored = null) {
    if (d.kind !== 'md') return
    const prev = restored ?? latest(d.id)
    run(
      'INSERT INTO md_versions VALUES (?,?,?,?,?,?,?,?)',
      d.id,
      d.revision,
      d.title,
      d.entry,
      d.owner,
      source,
      d.modified,
      restored,
    )
    if (prev != null) {
      run(
        `INSERT INTO md_files SELECT f.doc,?,f.path,f.digest FROM md_files f
        JOIN files ON files.doc=f.doc AND files.path=f.path
        WHERE f.doc=? AND f.revision=?`,
        d.revision,
        d.id,
        prev,
      )
    }
    const paths =
      changed ??
      all('SELECT path FROM files WHERE doc=?', d.id).map((f) => f.path)
    for (const path of new Set(paths)) {
      const file = one(
        'SELECT content FROM files WHERE doc=? AND path=?',
        d.id,
        path,
      )
      if (!file) continue
      const digest = hash(file.content ?? '')
      // Copy the blob in SQLite. Some Node versions bind a zero-byte array
      // returned by SQLite as NULL, which would drop blank document versions.
      run(
        'INSERT OR IGNORE INTO md_blobs SELECT doc,?,coalesce(content,zeroblob(0)) FROM files WHERE doc=? AND path=?',
        digest,
        d.id,
        path,
      )
      run(
        'INSERT OR REPLACE INTO md_files VALUES(?,?,?,?)',
        d.id,
        d.revision,
        path,
        digest,
      )
    }
  }
  function baseline(d) {
    if (d?.kind === 'md' && latest(d.id) == null) snapshot(d, 'baseline')
  }
  function version(d, rev) {
    const item = one(
      'SELECT * FROM md_versions WHERE doc=? AND revision=?',
      d.id,
      rev,
    )
    check(item, 404)
    return item
  }
  function preview(d, rev) {
    const item = version(d, rev)
    const files = all(
      'SELECT path,digest FROM md_files WHERE doc=? AND revision=? ORDER BY path',
      d.id,
      rev,
    )
    const { content } = one(
      `SELECT CASE WHEN length(content)<=1048576 THEN content END AS content FROM md_blobs
      WHERE doc=? AND digest=?`,
      d.id,
      files.find((f) => f.path === item.entry).digest,
    )
    return {
      ...item,
      files,
      text: content == null ? null : Buffer.from(content).toString('utf8'),
    }
  }
  function restore(d, rev, expected) {
    check(
      expected === d.revision,
      409,
      '문서가 변경됐습니다. 새로고침 후 다시 시도하세요.',
    )
    const item = version(d, rev)
    check(rev !== latest(d.id), 409)
    transaction(() => {
      run('DELETE FROM files WHERE doc=?', d.id)
      run(
        `INSERT INTO files SELECT f.doc,f.path,b.content FROM md_files f JOIN md_blobs b
        ON f.doc=b.doc AND f.digest=b.digest WHERE f.doc=? AND f.revision=?`,
        d.id,
        rev,
      )
      run(
        'UPDATE docs SET title=?,entry=?,modified=?,revision=revision+1 WHERE id=?',
        item.title,
        item.entry,
        Date.now(),
        d.id,
      )
      snapshot(getDoc(d.id), 'restore', [], rev)
    })
    return {}
  }
  const uuid = z.string().uuid()
  const message = z.string().trim().min(1).max(4000)
  const anchor = z
    .object({
      quote: z.string().min(1).max(1000),
      before: z.string().max(64),
      after: z.string().max(64),
      offset: z.number().int().nonnegative(),
    })
    .strict()
  const action = z.discriminatedUnion('action', [
    z
      .object({
        action: z.literal('add'),
        message,
        anchor: anchor.optional(),
        revision: z.number().int().positive(),
      })
      .strict(),
    z.object({ action: z.literal('reply'), id: uuid, message }).strict(),
    z
      .object({ action: z.literal('resolve'), id: uuid, done: z.boolean() })
      .strict(),
    z.object({ action: z.literal('edit'), id: uuid, message }).strict(),
    z.object({ action: z.literal('delete'), id: uuid }).strict(),
  ])
  function comments(d) {
    return all(
      'SELECT * FROM md_comments WHERE doc=? ORDER BY created,rowid',
      d.id,
    ).map((row) => ({ ...row, anchor: JSON.parse(row.anchor) }))
  }
  function annotate(d, name, input) {
    const x = action.parse(input)
    const item =
      x.id && one('SELECT * FROM md_comments WHERE doc=? AND id=?', d.id, x.id)
    if (x.id) check(item, 404)
    if (x.action === 'resolve') {
      check(!item.parent && (name === d.owner || name === item.author), 403)
      run(
        'UPDATE md_comments SET resolved=? WHERE id=?',
        x.done ? name : null,
        item.id,
      )
    } else if (x.action === 'add' || x.action === 'reply') {
      if (item)
        check(!item.parent && !item.resolved, 409, '이미 해결된 댓글입니다.')
      else
        check(
          x.revision === d.revision,
          409,
          '문서가 변경됐습니다. 새로고침 후 다시 시도하세요.',
        )
      run(
        'INSERT INTO md_comments VALUES(?,?,?,?,?,?,?,?,NULL,NULL)',
        randomUUID(),
        d.id,
        item?.id ?? null,
        name,
        x.message,
        x.anchor ? JSON.stringify(x.anchor) : null,
        d.revision,
        Date.now(),
      )
    } else {
      check(item.author === name && item.message, 403)
      if (x.action === 'edit') {
        run(
          'UPDATE md_comments SET message=?,edited=? WHERE id=?',
          x.message,
          Date.now(),
          item.id,
        )
      } else if (
        !item.parent &&
        one('SELECT 1 FROM md_comments WHERE parent=?', item.id)
      ) {
        // Deleting the opening message must not delete other people's replies.
        run("UPDATE md_comments SET message='',anchor=NULL WHERE id=?", item.id)
      } else {
        run('DELETE FROM md_comments WHERE id=?', item.id)
        if (item.parent)
          run(
            "DELETE FROM md_comments WHERE id=? AND message='' AND NOT EXISTS(SELECT 1 FROM md_comments WHERE parent=?)",
            item.parent,
            item.parent,
          )
      }
    }
    return comments(d)
  }
  function route([, id, resource, num], user, method, body) {
    const d = getDoc(id)
    check(d.kind === 'md', 404)
    check(user.kind === 'web', 403)
    if (resource === 'comments' && !num) {
      if (method === 'GET') return comments(d)
      if (method === 'POST') return annotate(d, user.name, body)
    }
    if (resource === 'versions') {
      check(d.owner === user.name, 403)
      if (method === 'GET') {
        if (num) return preview(d, Number(num))
        if (latest(d.id) == null) transaction(() => baseline(d))
        return all(
          'SELECT * FROM md_versions WHERE doc=? ORDER BY revision DESC',
          d.id,
        )
      }
      if (method === 'POST' && num && body.action === 'restore')
        return restore(d, Number(num), body.revision)
    }
    check(false, 405)
  }
  return { baseline, snapshot, route }
}
