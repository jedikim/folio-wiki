// Consent is scoped to the owner's exact file paths and a specific sealed
// key. No API secrets, copied text or long-lived login tokens in this queue.
import { createHash, randomUUID } from 'node:crypto'
import { embedding, models } from './gemini.mjs'
import { supported } from './files.mjs'

const textFile = /\.(?:md|markdown|htm|html)$/i
const day = 86400000
export const checkpoint = (now) =>
  Math.floor((now + 5 * 3600000) / day) * day - 5 * 3600000 // 04:00 KST
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
export function refreshQueue({
  db,
  one,
  all,
  run,
  check,
  index,
  pending,
  inflight,
  cancel,
}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_watch(
      doc TEXT NOT NULL REFERENCES docs(id) ON DELETE CASCADE, path TEXT NOT NULL,
      approval TEXT NOT NULL UNIQUE, keyId TEXT NOT NULL REFERENCES ai_keys(id) ON DELETE CASCADE,
      model TEXT NOT NULL, lang TEXT NOT NULL, retry INTEGER DEFAULT 0, attempts INTEGER DEFAULT 0,
      checked INTEGER DEFAULT 0, digest TEXT, PRIMARY KEY(doc,path));
    CREATE TRIGGER IF NOT EXISTS forget_ai_watch AFTER UPDATE OF kind,visibility,owner ON docs
      WHEN NEW.visibility!='team' OR NEW.kind NOT IN ('html','md') OR OLD.owner!=NEW.owner
      BEGIN DELETE FROM ai_watch WHERE doc=NEW.id; END;
    CREATE TRIGGER IF NOT EXISTS reset_ai_watch AFTER INSERT ON files
      BEGIN UPDATE ai_watch SET attempts=0, retry=0, checked=0, digest=NULL
        WHERE doc=NEW.doc AND path=NEW.path; END;
    CREATE TRIGGER IF NOT EXISTS update_ai_watch AFTER UPDATE OF content ON files
      BEGIN UPDATE ai_watch SET attempts=0, retry=0, checked=0, digest=NULL
        WHERE doc=NEW.doc AND path=NEW.path; END;
  `)
  // Migrate previously approved jobs when a generation model is retired.
  // A generator upgrade does not change the embedding space.
  run(
    'UPDATE ai_watch SET model=? WHERE model NOT IN (' +
      models.map(() => '?').join(',') +
      ')',
    models[0],
    ...models,
  )
  const eligible = "d.kind IN ('html','md') AND d.visibility='team'"
  const join =
    ` FROM ai_watch w JOIN docs d ON w.doc=d.id
    JOIN ai_keys k ON k.id=w.keyId AND k.owner=d.owner
    JOIN files f ON w.doc=f.doc AND w.path=f.path
    LEFT JOIN ai_sources a ON a.doc=w.doc AND a.path=w.path WHERE ` + eligible
  function coverage(owner) {
    const files = all(
      `SELECT d.id AS doc,d.title,d.revision,f.path,length(f.content) AS size,
      a.id AS indexed,w.model AS refreshModel,w.approval IS NOT NULL AS watching,w.attempts,w.checked
      FROM docs d JOIN files f ON d.id=f.doc
      LEFT JOIN ai_sources a ON a.doc=d.id AND a.path=f.path
      LEFT JOIN ai_watch w ON w.doc=d.id AND w.path=f.path
      WHERE d.owner=? AND ` + eligible,
      owner,
    ).filter(
      (f) => textFile.test(f.path) && (f.watching || supported(f.path, f.size)),
    )
    return { files }
  }
  function configure(owner, targets, options) {
    const approved = new Set(
      coverage(owner).files.map((f) =>
        JSON.stringify([f.doc, f.path, f.revision]),
      ),
    )
    if (options)
      check(
        one('SELECT 1 FROM ai_keys WHERE id=? AND owner=?', options.key, owner),
        403,
      )
    for (const { doc, path, revision } of targets)
      check(
        approved.has(JSON.stringify([doc, path, revision])),
        409,
        '파일 목록이 변경됐습니다. 다시 열어 주세요.',
      )
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const { doc, path } of targets) {
        if (options)
          run(
            'INSERT OR REPLACE INTO ai_watch(doc,path,approval,keyId,model,lang) VALUES(?,?,?,?,?,?)',
            doc,
            path,
            randomUUID(),
            options.key,
            options.model,
            options.lang,
          )
        else run('DELETE FROM ai_watch WHERE doc=? AND path=?', doc, path)
      }
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    if (!options)
      for (const id of new Set(targets.map((t) => t.doc))) cancel(id)
    return { count: targets.length }
  }
  // Files are invalidated by SQLite triggers in the same transaction as the
  // edit. Audit once per KST day as well, including after a missed run.
  let busy = false
  async function tick() {
    if (busy) return
    busy = true
    try {
      const now = Date.now()
      run(
        'DELETE FROM ai_watch WHERE NOT EXISTS (SELECT 1 FROM files WHERE doc=ai_watch.doc AND path=ai_watch.path)',
      )
      const audit = all(
        'SELECT w.doc,w.path,w.digest,a.embedding' +
          join +
          ' AND w.checked<? AND a.id IS NOT NULL LIMIT 50',
        checkpoint(now),
      )
      for (const f of audit) {
        const hash = digest(
          one('SELECT content FROM files WHERE doc=? AND path=?', f.doc, f.path)
            .content,
        )
        if (f.embedding !== embedding || (f.digest && hash !== f.digest))
          run('DELETE FROM ai_sources WHERE doc=? AND path=?', f.doc, f.path)
        else
          run(
            'UPDATE ai_watch SET checked=?,digest=?,attempts=0,retry=0 WHERE doc=? AND path=?',
            now,
            hash,
            f.doc,
            f.path,
          )
      }
      const row = all(
        'SELECT w.*,d.owner,d.modified,d.revision' +
          join +
          ' AND a.id IS NULL AND w.retry<=? AND d.modified<=? ORDER BY w.retry,d.modified LIMIT 50',
        now,
        now - 15000,
      ).find((r) => !inflight.has(r.owner))
      if (!row) return
      const {
        owner,
        approval,
        doc,
        path,
        revision,
        model,
        lang,
        keyId: key,
      } = row
      const job = {
        docs: new Map([[doc, revision]]),
        controller: new AbortController(),
      }
      const validate = () => {
        check(
          !job.controller.signal.aborted &&
            one(
              'SELECT 1' +
                join +
                ' AND w.approval=? AND d.revision=? AND a.id IS NULL',
              approval,
              revision,
            ),
          409,
        )
      }
      pending.add(job)
      try {
        const bytes = one(
          'SELECT content FROM files WHERE doc=? AND path=?',
          doc,
          path,
        ).content
        if (!textFile.test(path) || !supported(path, bytes.length))
          throw Error('Unsupported')
        const hash = digest(bytes)
        await index(
          { owner, key, model, lang, validate, signal: job.controller.signal },
          doc,
          path,
          bytes,
        )
        run(
          'UPDATE ai_watch SET checked=?,digest=?,attempts=0,retry=0 WHERE approval=?',
          Date.now(),
          hash,
          approval,
        )
      } catch (e) {
        // Only the still-approved version may be retried. Back off on
        // provider failures, but never leave a file permanently skipped.
        const wait =
          e.status === 409
            ? 15000
            : Math.min(6 * 3600000, 60000 * 2 ** Math.min(row.attempts, 9))
        run(
          'UPDATE ai_watch SET retry=?,attempts=attempts+1 WHERE approval=?',
          Date.now() + wait,
          approval,
        )
      } finally {
        pending.delete(job)
      }
    } finally {
      busy = false
    }
  }
  const timer = setInterval(
    () => tick().catch(() => console.error('AI index check failed')),
    5000,
  )
  timer.unref()
  return { configure, coverage, tick, stop: () => clearInterval(timer) }
}
