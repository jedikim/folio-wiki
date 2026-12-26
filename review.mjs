import { annotateSource, mentions, positions } from './cc.mjs'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'

// Review metadata never enters the document file namespace or public routes.
export function review({
  db,
  profiles,
  nameFor,
  one,
  all,
  run,
  check,
  transaction,
  hash,
  getDoc,
  save,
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
    CREATE TABLE IF NOT EXISTS md_annotated (
      doc TEXT PRIMARY KEY REFERENCES docs ON DELETE CASCADE,
      entry TEXT NOT NULL, source TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS md_notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
      comment TEXT NOT NULL REFERENCES md_comments ON DELETE CASCADE,
      reason TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0,
      UNIQUE(recipient,comment)
    );
    CREATE INDEX IF NOT EXISTS md_inbox ON md_notifications(recipient,seen,id);
    CREATE INDEX IF NOT EXISTS md_notification_comment ON md_notifications(comment);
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
      refreshSource(d.id)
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
      matches: z.number().int().positive().max(10000).optional(),
      ordinal: z.number().int().positive().max(10000).optional(),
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
  const members = () =>
    all('SELECT name FROM users ORDER BY name').map((r) => r.name)
  function comments(d) {
    const users = new Map(profiles().map((u) => [u.name, u.displayName]))
    return all(
      'SELECT * FROM md_comments WHERE doc=? ORDER BY created,rowid',
      d.id,
    ).map((row) => {
      const ids = mentions(row.message, users)
      return {
        ...row,
        authorDisplayName: users.get(row.author),
        resolvedDisplayName: users.get(row.resolved),
        anchor: JSON.parse(row.anchor),
        mentions: ids,
        mentionNames: Object.fromEntries(ids.map((id) => [id, users.get(id)])),
      }
    })
  }
  function refreshSource(id, rows) {
    if (!rows && !one('SELECT 1 FROM md_comments WHERE doc=? LIMIT 1', id)) {
      run('DELETE FROM md_annotated WHERE doc=?', id)
      return
    }
    const d = getDoc(id)
    const entry = one(
      'SELECT content FROM files WHERE doc=? AND path=?',
      id,
      d.entry,
    )
    const raw = Buffer.from(entry.content ?? []).toString('utf8')
    const notes = rows ?? comments(d)
    if (notes.length) {
      const source = annotateSource(raw, notes)
      run(
        'INSERT OR REPLACE INTO md_annotated(doc,entry,source) VALUES(?,?,?)',
        id,
        d.entry,
        source,
      )
      return source
    }
    run('DELETE FROM md_annotated WHERE doc=?', id)
    return raw
  }
  function notify(d, id, name, message, parent, old) {
    if (d.visibility === 'private') return
    const users = new Set(members())
    const targets = new Map()
    if (old === undefined) {
      targets.set(d.owner, 'comment')
      if (parent) targets.set(parent.author, 'reply')
    }
    const prior = new Set(mentions(old || '', users))
    for (const target of mentions(message, users))
      if (!prior.has(target)) targets.set(target, 'mention')
    targets.delete(name)
    for (const [target, reason] of targets)
      run(
        'INSERT OR IGNORE INTO md_notifications(recipient,comment,reason,created) VALUES(?,?,?,?)',
        target,
        id,
        reason,
        Date.now(),
      )
  }
  function inbox(user, method, body) {
    check(user.kind === 'web', 403)
    if (method === 'POST') {
      const x = z
        .union([
          z.object({ id: z.number().int().positive() }).strict(),
          z.object({ through: z.number().int().positive() }).strict(),
        ])
        .parse(body)
      run(
        x.id
          ? 'UPDATE md_notifications SET seen=1 WHERE recipient=? AND id=?'
          : 'UPDATE md_notifications SET seen=1 WHERE recipient=? AND id<=?',
        user.name,
        x.id ?? x.through,
      )
    } else check(method === 'GET', 405)
    const rows = all(
      `SELECT n.id,n.comment,n.reason,n.seen,n.created,c.author,c.doc,
      (SELECT displayName FROM profiles WHERE name=c.author) AS authorDisplayName,
      substr(c.message,1,180) AS message,d.title FROM md_notifications n
      JOIN md_comments c ON c.id=n.comment JOIN docs d ON d.id=c.doc
      WHERE n.recipient=? AND (d.visibility='team' OR d.owner=n.recipient) ORDER BY n.seen,n.id DESC LIMIT 100`,
      user.name,
    )
    const counts = one(
      `SELECT count(*) AS unread FROM md_notifications n JOIN md_comments c ON c.id=n.comment
       JOIN docs d ON d.id=c.doc WHERE n.recipient=? AND n.seen=0 AND (d.visibility='team' OR d.owner=n.recipient)`,
      user.name,
    )
    return { ...counts, rows }
  }
  function annotate(d, name, input, single = false) {
    let created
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
      if (item) {
        let parent = item,
          depth = 1
        while (parent.parent) {
          parent = one(
            'SELECT parent,resolved FROM md_comments WHERE doc=? AND id=?',
            d.id,
            parent.parent,
          )
          check(parent && ++depth < 20, 400, '답글은 20단계까지 가능합니다.')
        }
        check(!parent.resolved, 409, '이미 해결된 댓글입니다.')
      } else
        check(
          x.revision === d.revision,
          409,
          '문서가 변경됐습니다. 새로고침 후 다시 시도하세요.',
        )
      const id = randomUUID()
      created = id
      run(
        'INSERT INTO md_comments VALUES(?,?,?,?,?,?,?,?,NULL,NULL)',
        id,
        d.id,
        item?.id ?? null,
        name,
        x.message,
        x.anchor ? JSON.stringify(x.anchor) : null,
        d.revision,
        Date.now(),
      )
      notify(d, id, name, x.message, item)
    } else {
      check(item.author === name && item.message, 403)
      if (x.action === 'edit') {
        run(
          'UPDATE md_comments SET message=?,edited=? WHERE id=?',
          x.message,
          Date.now(),
          item.id,
        )
        notify(d, item.id, name, x.message, null, item.message)
      } else {
        run('DELETE FROM md_notifications WHERE comment=?', item.id)
        run("UPDATE md_comments SET message='' WHERE id=?", item.id)
        let current = item
        while (
          current &&
          !one('SELECT 1 FROM md_comments WHERE parent=?', current.id)
        ) {
          run('DELETE FROM md_comments WHERE id=?', current.id)
          current =
            current.parent &&
            one(
              "SELECT * FROM md_comments WHERE id=? AND message=''",
              current.parent,
            )
        }
      }
    }
    const rows = comments(d)
    refreshSource(d.id, rows)
    return single ? rows.find((r) => r.id === created) : rows
  }
  const editPassage = z
    .object({
      commentId: uuid,
      revision: z.number().int().positive(),
      expected: z.string().min(1).max(1000),
      replacement: z.string().min(1).max(1000),
    })
    .strict()

  function feedback(d, user, method, body, page) {
    const writing = method === 'POST'
    check(method === 'GET' || (writing && !page), 405)
    if (writing) check(user.name === d.owner, 403)
    const edit = writing && editPassage.parse(body)
    if (writing)
      check(
        edit.revision === d.revision,
        409,
        'Reload comments. Document revision changed.',
      )
    const rows = comments(d)
    const roots = new Map()
    for (const row of rows)
      roots.set(row.id, row.parent ? roots.get(row.parent) : row)
    const markdown = Buffer.from(
      one('SELECT content FROM files WHERE doc=? AND path=?', d.id, d.entry)
        .content,
    ).toString('utf8')
    const locate = rows.some((r) => r.anchor) ? positions(markdown) : null
    if (!writing) {
      const offset = Number(page || 0)
      const items = rows.slice(offset, offset + 25).map((row) => {
        const root = roots.get(row.id)
        const match = !row.parent && row.anchor ? locate(row.anchor) : null
        return {
          ...row,
          threadId: root.id,
          resolved: root.resolved,
          resolvedDisplayName: root.resolvedDisplayName,
          detached: !!row.anchor && !match,
          range: match?.range ?? null,
          canEditPassage: !!(
            user.name === d.owner &&
            !root.resolved &&
            match?.range &&
            row.message
          ),
        }
      })
      return {
        id: d.id,
        entry: d.entry,
        revision: d.revision,
        owner: d.owner,
        ownerDisplayName: nameFor(d.owner),
        comments: items,
        total: rows.length,
        nextOffset:
          offset + items.length < rows.length ? offset + items.length : null,
      }
    }
    const root = roots.get(edit.commentId)
    check(root && rows.find((r) => r.id === edit.commentId)?.message, 404)
    check(
      root.message &&
        !root.resolved &&
        root.anchor &&
        root.anchor.quote === edit.expected,
      409,
      'Check the open thread and its exact quote.',
    )
    const match = locate(root.anchor)
    check(
      match?.range,
      409,
      'Passage is detached, ambiguous or crosses formatting.',
    )
    const { start, end } = match.range
    const replacement = edit.replacement
    check(
      replacement.trim() &&
        replacement !== edit.expected &&
        !replacement.includes('<!-- [CC]'),
      400,
    )
    const next = markdown.slice(0, start) + replacement + markdown.slice(end)
    const updated = match.reanchor(replacement)
    check(
      positions(next)(updated)?.range?.start === start,
      409,
      'Choose plain replacement text that preserves the anchor.',
    )
    const file = { path: d.entry, base64: Buffer.from(next).toString('base64') }
    const result = save(d, { files: [file] }, user, () => {
      run(
        'UPDATE md_comments SET anchor=?,revision=? WHERE doc=? AND id=?',
        JSON.stringify(updated),
        d.revision + 1,
        d.id,
        root.id,
      )
    })
    return {
      id: d.id,
      threadId: root.id,
      revision: result.revision,
      entry: d.entry,
      quote: replacement,
    }
  }
  function route([, id, resource, num], user, method, body) {
    const d = getDoc(id, user)
    check(d.kind === 'md', 404)
    if (user.kind === 'mcp') {
      if (resource === 'feedback') return feedback(d, user, method, body, num)
      if (
        resource === 'comments' &&
        !num &&
        method === 'POST' &&
        body.action === 'reply'
      ) {
        return transaction(() => annotate(d, user.name, body, true))
      }
      check(false, 403)
    }
    check(user.kind === 'web', 403)
    if (resource === 'source' && !num && method === 'GET') {
      const saved = one('SELECT source FROM md_annotated WHERE doc=?', d.id)
      return {
        entry: d.entry,
        source: saved?.source ?? refreshSource(d.id, comments(d)),
      }
    }
    if (resource === 'comments' && !num) {
      if (method === 'GET') return comments(d)
      if (method === 'POST')
        return transaction(() => annotate(d, user.name, body))
    }
    if (resource === 'versions') {
      check(d.owner === user.name, 403)
      if (method === 'GET') {
        if (num) return preview(d, Number(num))
        if (latest(d.id) == null) transaction(() => baseline(d))
        return all(
          'SELECT v.*, (SELECT displayName FROM profiles WHERE name=v.author) AS authorDisplayName FROM md_versions v WHERE doc=? ORDER BY revision DESC',
          d.id,
        )
      }
      if (method === 'POST' && num && body.action === 'restore')
        return restore(d, Number(num), body.revision)
    }
    check(false, 405)
  }
  return { baseline, snapshot, route, refreshSource, inbox, members, anchor }
}
