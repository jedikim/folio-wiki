import { test, expect } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
import { credentials } from '../ai/credentials.mjs'
import { v1Name } from '../compat.mjs'

test('upgrade stored Gemini labels without replacing keys, jobs or custom labels', () => {
  const db = new DatabaseSync(':memory:')
  const one = (sql, ...args) => db.prepare(sql).get(...args)
  const all = (sql, ...args) => db.prepare(sql).all(...args)
  const run = (sql, ...args) => db.prepare(sql).run(...args)
  const start = () => credentials({ db, root: ':memory:', one, all, run })
  try {
    db.exec(
      "CREATE TABLE users(name TEXT PRIMARY KEY); INSERT INTO users VALUES('user'),('second')",
    )
    start()
    const insert = (id, user, label) =>
      run(
        "INSERT INTO ai_keys VALUES(?,?,?,'kid','cipher','iv','wrapped')",
        id,
        user,
        label,
      )
    insert('1', 'user', v1Name + ' Gemini')
    insert('2', 'user', 'Team Gemini')
    insert('3', 'second', 'Wikigent Gemini')
    insert('4', 'second', v1Name.toLowerCase() + ' gemini')
    db.exec(
      "CREATE TABLE jobs(keyId TEXT REFERENCES ai_keys(id) ON DELETE CASCADE); INSERT INTO jobs VALUES('1'),('4')",
    )
    const ids = () =>
      all('SELECT id,owner,kid,cipher,iv,wrapped FROM ai_keys ORDER BY id')
    const before = ids()
    start()
    start()
    expect(ids()).toEqual(before)
    expect(one('SELECT count(*) AS n FROM jobs').n).toBe(2)
    expect(
      all('SELECT label FROM ai_keys ORDER BY id').map((r) => r.label),
    ).toEqual([
      'Wikigent Gemini',
      'Team Gemini',
      'Wikigent Gemini',
      'Wikigent Gemini 2',
    ])
  } finally {
    db.close()
  }
})

test('UI, translations and built pages do not contain the old product name', () => {
  const old = /wiki[\s_.-]*crew/i
  const paths = ['src', 'public', 'dist'].flatMap((root) =>
    readdirSync(root, { recursive: true })
      .filter((f) =>
        root === 'dist'
          ? /^(index|board\/index)\.html$/.test(f)
          : /\.(?:astro|js|css|json|svg|html)$/.test(f),
      )
      .map((f) => root + '/' + f),
  )
  expect(paths).toContain('dist/index.html')
  expect(
    paths.filter(
      (p) => old.test(p) || old.test(readFileSync(p, 'utf8').normalize('NFKC')),
    ),
  ).toEqual([])
})
