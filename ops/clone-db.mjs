// Clone a trusted Wikigent export or live local database into a NEW data
// directory. Never open the source for writing or overwrite a running site.
import { DatabaseSync, backup } from 'node:sqlite'
import { mkdirSync, rmSync, chmodSync } from 'node:fs'
import { resolve } from 'node:path'
const [source, directory, flag, ...extra] = process.argv.slice(2)
if (!source || !directory || (flag && flag !== '--exact') || extra.length) {
  console.error(
    'Usage: node ops/clone-db.mjs SOURCE.sqlite NEW_DIRECTORY [--exact]',
  )
  process.exit(2)
}
function verify(db) {
  db.exec('PRAGMA trusted_schema=OFF')
  if (
    db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
    db.prepare('PRAGMA foreign_key_check').get()
  )
    throw Error('Database integrity check failed')
  for (const name of [
    'users',
    'tokens',
    'docs',
    'files',
    'outline',
    'vaults',
    'md_versions',
    'md_comments',
    'board_access',
  ]) {
    if (
      !db
        .prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?")
        .get(name)
    )
      throw Error('Incomplete Wikigent database')
  }
}
const target = resolve(directory, 'wikigent.sqlite')
const input = new DatabaseSync(resolve(source), { readOnly: true })
try {
  verify(input)
  mkdirSync(directory, { mode: 0o700 })
  try {
    await backup(input, target)
    chmodSync(target, 0o600)
    const db = new DatabaseSync(target)
    try {
      db.exec('PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON;')
      if (
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='s3_schedule'",
          )
          .get()
      )
        db.exec('UPDATE s3_schedule SET enabled=0')
      if (
        db
          .prepare(
            "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='ai_watch'",
          )
          .get()
      )
        db.exec('DELETE FROM ai_watch')
      if (flag !== '--exact') {
        db.exec(
          'BEGIN IMMEDIATE; DELETE FROM tokens; UPDATE docs SET share=NULL WHERE share IS NOT NULL; COMMIT',
        )
      }
      verify(db)
      const total = db.prepare('SELECT count(*) AS n FROM docs').get().n
      console.log(
        'Verified',
        total,
        'documents.',
        flag === '--exact'
          ? 'Exact copy including tokens and links.'
          : 'Tokens and public links disabled.',
      )
    } finally {
      db.close()
    }
  } catch (error) {
    rmSync(target, { force: true })
    for (const suffix of ['-shm', '-wal', '-journal'])
      rmSync(target + suffix, { force: true })
    throw error
  }
} finally {
  input.close()
}
