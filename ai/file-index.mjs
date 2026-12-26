import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { clean, extension, documentTypes } from './files.mjs'

const reader = fileURLToPath(new URL('./read-document.mjs', import.meta.url))
function readDocument(ext, bytes) {
  return new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      ['--max-old-space-size=128', reader, ext],
      {
        env: { RAYON_NUM_THREADS: '1', TOKIO_WORKER_THREADS: '1' },
        timeout: 15000,
        killSignal: 'SIGKILL',
        maxBuffer: 2200000,
      },
      (err, out) =>
        resolve(
          err ? '' : clean(out.replaceAll('\0', '')).normalize('NFC').trim(),
        ),
    )
    child.stdin.on('error', () => {})
    child.stdin.end(bytes)
  })
}

export function documentIndex({ db, one, all, run }) {
  // The file row, not the page revision, owns its derived text. Replacing,
  // restoring or encrypting a file invalidates its text in the same transaction.
  db.exec(`
    CREATE TABLE IF NOT EXISTS file_text(
      doc TEXT, path TEXT, body TEXT NOT NULL, PRIMARY KEY(doc,path),
      FOREIGN KEY(doc,path) REFERENCES files(doc,path) ON DELETE CASCADE);
    CREATE TRIGGER IF NOT EXISTS text_on_insert AFTER INSERT ON files
      BEGIN DELETE FROM file_text WHERE doc=NEW.doc AND path=NEW.path; END;
    CREATE TRIGGER IF NOT EXISTS text_on_update AFTER UPDATE ON files
      BEGIN DELETE FROM file_text WHERE doc=OLD.doc AND path=OLD.path; END;
    CREATE TRIGGER IF NOT EXISTS text_on_seal AFTER UPDATE OF kind ON docs
      WHEN NEW.kind NOT IN ('md','html')
      BEGIN DELETE FROM file_text WHERE doc=NEW.id; END;
  `)
  let working,
    again = false
  async function drain() {
    do {
      again = false
      const pending =
        all(`SELECT f.doc,f.path FROM files f JOIN docs d ON f.doc=d.id
        LEFT JOIN file_text t ON f.doc=t.doc AND f.path=t.path
        WHERE d.kind IN ('md','html') AND t.doc IS NULL AND length(f.content) BETWEEN 1 AND 33554432`)
      for (const { doc, path } of pending) {
        const ext = extension(path)
        if (!documentTypes.has(ext)) continue
        const row = one(
          `SELECT content FROM files JOIN docs ON doc=id
          WHERE doc=? AND path=? AND kind IN ('md','html') AND length(content)<=33554432`,
          doc,
          path,
        )
        if (!row) continue
        const text = await readDocument(ext, row.content)
        // Recheck the exact blob after the asynchronous parse. An intervening
        // save can replace a path without changing its name or length.
        run(
          `INSERT OR IGNORE INTO file_text SELECT doc,path,? FROM files JOIN docs ON doc=id
          WHERE doc=? AND path=? AND kind IN ('md','html') AND content=?`,
          text,
          doc,
          path,
          row.content,
        )
      }
    } while (again)
  }
  function schedule() {
    if (working) {
      again = true
      return working
    }
    working = drain()
      .catch(() => console.warn('Document indexing interrupted'))
      .finally(() => {
        working = null
      })
    return working
  }
  schedule()
  return {
    schedule,
    async ready() {
      if (!working) return
      let timer
      try {
        await Promise.race([
          working,
          new Promise((r) => {
            timer = setTimeout(r, 2000)
          }),
        ])
      } finally {
        clearTimeout(timer)
      }
    },
    async get(doc, path) {
      await schedule()
      return one('SELECT body FROM file_text WHERE doc=? AND path=?', doc, path)
        ?.body
    },
  }
}
