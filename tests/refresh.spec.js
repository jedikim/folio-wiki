import { test, expect } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { checkpoint, refreshQueue } from '../ai/refresh.mjs'
import { rank, extract } from '../ai/files.mjs'
import { embedding } from '../ai/gemini.mjs'

test('04:00 Seoul catches up after a missed run and checks unchanged files locally', async () => {
  const boundary = Date.parse('2026-12-27T04:00:00+09:00')
  expect(checkpoint(boundary - 1)).toBe(boundary - 86400000)
  expect(checkpoint(boundary)).toBe(boundary)
  expect(checkpoint(boundary + 20 * 3600000)).toBe(boundary)
  const db = new DatabaseSync(':memory:')
  db.exec(`PRAGMA foreign_keys=ON;
 CREATE TABLE docs(id PRIMARY KEY,title,owner,kind,visibility,revision,modified);
 CREATE TABLE files(doc,path,content);
 CREATE TABLE ai_keys(id PRIMARY KEY,owner);
 CREATE TABLE ai_sources(id PRIMARY KEY,doc,path,embedding);
 INSERT INTO docs VALUES('d','demo','owner','html','team',1,0);
 INSERT INTO ai_keys VALUES('k','owner');
 INSERT INTO files VALUES('d','index.html','first'),('d','other.md','second'),('d','video.mp4','ignore');
 `)
  const one = (q, ...args) => db.prepare(q).get(...args)
  const all = (q, ...args) => db.prepare(q).all(...args)
  const run = (q, ...args) => db.prepare(q).run(...args)
  const calls = []
  let fail = false
  const queue = refreshQueue({
    db,
    one,
    all,
    run,
    pending: new Set(),
    inflight: new Set(),
    cancel() {},
    check(ok) {
      if (!ok) throw Error('rejected')
    },
    async index({ validate }, doc, path) {
      validate()
      calls.push(path)
      if (fail) throw Error('offline')
      run(
        'INSERT INTO ai_sources VALUES(?,?,?,?)',
        calls.length,
        doc,
        path,
        embedding,
      )
    },
  })
  queue.stop()
  try {
    const files = queue.coverage('owner').files
    expect(files).toHaveLength(2)
    const options = { key: 'k', model: 'm', lang: 'ko' }
    expect(() => queue.configure('other', files, options)).toThrow()
    queue.configure('owner', files, options)
    await queue.tick()
    await queue.tick()
    expect(calls).toHaveLength(2)
    run('UPDATE ai_watch SET checked=0')
    await queue.tick()
    expect(one('SELECT min(checked) n FROM ai_watch').n).toBeGreaterThanOrEqual(
      checkpoint(Date.now()),
    )
    expect(calls).toHaveLength(2)
    // Simulate stale digest and a transient provider error, then retry.
    run("UPDATE ai_watch SET checked=0,digest='old' WHERE path='other.md'")
    fail = true
    await queue.tick()
    await queue.tick()
    expect(calls.slice(2)).toEqual(['other.md'])
    expect(
      one("SELECT attempts FROM ai_watch WHERE path='other.md'").attempts,
    ).toBe(1)
    fail = false
    run('UPDATE ai_watch SET retry=0')
    await queue.tick()
    expect(calls.slice(2)).toEqual(['other.md', 'other.md'])
    run("UPDATE docs SET visibility='private'")
    expect(one('SELECT count(*) n FROM ai_watch').n).toBe(0)
    expect(queue.coverage('owner').files).toEqual([])
  } finally {
    db.close()
  }
})
test('large HTML ignores scripts, semantic ranking excludes keyword-only hits', () => {
  const data = Buffer.from(
    '<script>' + 'x'.repeat(1024 * 1024) + '</script><div>text</div>',
  )
  expect(
    extract('a.html', data, (ok) => {
      if (!ok) throw Error()
    }).text,
  ).toBe('text')
  const rows = ['power outage', 'battery'].map((text, i) => ({
    text,
    title: '',
    location: '',
    path: 'index.md',
    vector: i ? [0, 1] : [1, 0],
  }))
  expect(
    rank(rows, 'battery', [1, 0], false, 'semantic').map((r) => r.text),
  ).toEqual(['power outage'])
  expect(rank(rows, 'battery', [1, 0], false, 'hybrid')).toHaveLength(2)
})
