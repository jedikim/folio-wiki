import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const owner = { name: 'admin', password: 'test-only-12345' }
const peer = { name: 'viewer12', password: 'viewer-sample-12' }
const sample = (path, text) => ({
  path,
  base64: Buffer.from(text).toString('base64'),
})
const token = (key) => ({ Authorization: 'Bearer ' + key })
async function api(r, headers, path, data, status = 200) {
  const response = await r.fetch('/api/' + path, {
    headers,
    method: data === undefined ? 'GET' : 'POST',
    data,
  })
  expect(response.status(), path).toBe(status)
  return response.json()
}
async function login(p, account = owner) {
  await p.goto('/')
  await p.fill('[name=name]', account.name)
  await p.fill('[name=password]', account.password)
  await p.click('#signin button')
  await p.waitForSelector('#library')
  return token(await p.evaluate(() => localStorage.wikigent))
}
async function member(r, admin) {
  const result = await r.post('/api/users', { headers: admin, data: peer })
  expect([200, 409]).toContain(result.status())
  return token((await api(r, {}, 'login', peer)).token)
}
async function pin(p) {
  await p.fill('.vault-pad input', '한글보호-' + 'abcDEF0123456789')
  for (const d of '0237') await p.click('.vault-pad [data-digit="' + d + '"]')
  await p.click('.vault-pad .primary')
}
async function change(p, scope) {
  await p.click('.access-button')
  await p.click('[data-visibility=' + scope + ']')
  await p.click('#modal .primary')
  await expect(p.locator('.access-button')).toHaveText(
    scope === 'private' ? '비공개' : '팀 공개',
  )
}
test('private ACL protects metadata, search, tags, child paths, notices, files, links and MCP after a visibility change', async ({
  request: r,
  page: p,
}) => {
  const a = await login(p),
    b = await member(r, a)
  const m = token((await api(r, a, 'token', {})).token)
  const title = 'Visibility ' + randomUUID()
  const doc = await api(r, a, 'docs', {
    title,
    kind: 'md',
    entry: 'index.md',
    files: [sample('index.md', 'initial secret phrase 9181')],
  })
  const id = doc.id,
    path = 'docs/' + id,
    rev = 'review/' + id + '/'
  expect(doc.visibility).toBe('team')
  const child = await api(r, b, 'docs', {
    title: 'Other account',
    parent: id,
    kind: 'md',
    entry: 'index.md',
    files: [sample('index.md', 'child')],
  })
  const tagged = await api(r, a, 'tags', {
    id,
    revision: doc.revision,
    tags: ['privateTag9181'],
  })
  const link = await api(r, a, path + '/share', {
    revision: tagged.revision,
    enabled: true,
  })
  const prior = await api(r, b, path)
  const priorMcp = await api(r, m, path)
  const note = {
    action: 'add',
    message: '@viewer12 test',
    revision: link.revision,
  }
  await api(r, a, rev + 'comments', note)
  expect(
    (await api(r, b, 'notifications')).rows.some((x) => x.doc === id),
  ).toBeTruthy()
  for (const base of [
    prior.base,
    priorMcp.base,
    link.base,
    '/site/' + link.share + '/',
  ])
    expect((await r.get(base + 'index.md?raw')).status()).toBe(200)
  await api(
    r,
    b,
    path + '/visibility',
    { visibility: 'private', revision: link.revision },
    403,
  )
  const hidden = await api(r, a, path + '/visibility', {
    visibility: 'private',
    revision: link.revision,
  })
  await api(
    r,
    a,
    path + '/visibility',
    { visibility: 'team', revision: link.revision },
    409,
  )
  await api(
    r,
    a,
    path + '/share',
    { enabled: true, revision: hidden.revision },
    403,
  )
  await api(r, a, rev + 'comments', { ...note, revision: hidden.revision })
  expect(
    (await api(r, b, 'notifications')).rows.some((x) => x.doc === id),
  ).toBeFalsy()
  expect((await api(r, a, rev + 'comments')).length).toBe(2)
  for (const h of [b, m]) {
    const list = await api(r, h, 'docs')
    expect(JSON.stringify(list)).not.toContain(id)
    expect(list.find((x) => x.id === child.id).parent).toBeNull()
    for (const term of [
      title,
      '#privateTag9181',
      'initial secret phrase 9181',
    ]) {
      expect(await api(r, h, 'find', { query: term })).not.toContain(id)
      expect(await api(r, a, 'find', { query: term })).toContain(id)
    }
    for (const route of [
      path,
      ...['comments', 'feedback', 'versions', 'source'].map((x) => rev + x),
    ])
      await api(r, h, route, undefined, 404)
    await api(r, h, 'star', { id, enabled: true }, 404)
  }
  await api(
    r,
    b,
    'move',
    { id: child.id, parent: id, before: null, revision: child.revision },
    404,
  )
  await api(r, {}, 'public/' + link.share, undefined, 404)
  for (const base of [
    prior.base,
    priorMcp.base,
    link.base,
    '/site/' + link.share + '/',
  ])
    expect((await r.get(base + 'index.md?raw')).status()).toBe(404)
  expect((await r.get(hidden.base + 'index.md?raw')).ok()).toBeTruthy()
  await api(r, a, path + '/visibility', {
    visibility: 'team',
    revision: hidden.revision,
  })
  await api(r, b, path)
  await api(r, {}, 'public/' + link.share, undefined, 404)
})
test('private board closes connected web sockets and pollers, and only the owner can rejoin', async ({
  request: r,
  page: p,
}) => {
  const a = await login(p),
    b = await member(r, a)
  const d = await api(r, a, 'docs', { title: 'private-board', kind: 'board' })
  const id = d.id,
    room = 'collab/' + id
  const live = await api(r, b, room, { action: 'open' })
  await p.goto('/d/' + id)
  await p.waitForSelector('.board-head .access-button')
  // Reopen a team socket alongside the owner's board.
  await p.evaluate(
    ({ id, key }) =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket('ws://' + location.host + '/collab/' + id)
        ws.onopen = () => ws.send(JSON.stringify({ token: key }))
        ws.onmessage = (e) => {
          if (JSON.parse(e.data).type === 'init') resolve()
        }
        ws.onclose = (e) => {
          window.closedCode = e.code
          reject(Error('closed'))
        }
      }),
    { id, key: b.Authorization.slice(7) },
  )
  await change(p, 'private')
  await expect.poll(() => p.evaluate(() => window.closedCode)).toBe(4401)
  await api(r, b, 'docs/' + id, undefined, 404)
  await api(r, b, room, { action: 'open' }, 404)
  await api(r, b, room, { action: 'poll', client: live.client }, 410)
  await api(r, a, room, { action: 'open' })
  await change(p, 'team')
  await api(r, b, room, { action: 'open' })
})
for (const kind of ['md', 'html'])
  test(
    'all four access and encryption combinations for ' + kind,
    async ({ request: r, page: p, browserName }) => {
      test.setTimeout(100000)
      await p.setViewportSize({ width: 375, height: 825 })
      const a = await login(p),
        b = await member(r, a)
      const m = token((await api(r, a, 'token', {})).token)
      const unique = randomUUID()
      const title = 'Scope ' + unique,
        secret = '본문확인' + unique
      const source = kind === 'md' ? '# ' + secret : '<h1>' + secret + '</h1>'
      await p.click('#library .create')
      await p.fill('#new-title', title)
      await p.selectOption('#new-kind', kind)
      await p.click('[data-visibility=private]')
      await p.click('.encrypt-toggle')
      await expect(p.locator('[data-visibility=private]')).toHaveAttribute(
        'aria-pressed',
        'true',
      )
      if (process.env.ACCESS_SHOTS)
        await p.locator('#modal').screenshot({
          path:
            '.cache/evidence/visibility12-' + browserName + '-' + kind + '.png',
        })
      await p.click('#create-page')
      await pin(p)
      await pin(p)
      if (kind === 'md') await p.click('#actions .mode')
      await p.fill('#source', source)
      await p.click('#actions .primary')
      await p.waitForSelector('.access-button')
      const id = p.url().split('/').at(-1)
      const path = 'docs/' + id
      const check = async (visibility, encrypted) => {
        const mine = await api(r, a, path)
        expect(mine.visibility).toBe(visibility)
        expect(mine.kind).toBe(encrypted ? 'sealed' : kind)
        const priv = visibility === 'private'
        await expect(p.locator('.access-button')).toHaveText(
          priv ? '비공개' : '팀 공개',
        )
        await expect(p.locator('#actions .share')).toHaveCount(
          priv || encrypted ? 0 : 1,
        )
        for (const h of [b, m]) {
          const list = await api(r, h, 'find', { query: title })
          expect(list.includes(id)).toBe(!priv)
          expect(
            (await api(r, h, 'find', { query: secret })).includes(id),
          ).toBe(!priv && !encrypted)
          await api(
            r,
            h,
            path,
            undefined,
            priv ? 404 : encrypted && h === m ? 403 : 200,
          )
        }
        if (encrypted) {
          await api(r, b, 'vault/' + id, undefined, priv ? 404 : 200)
          await api(
            r,
            b,
            'vault/' + id + '/read',
            { ids: [] },
            priv ? 404 : 200,
          )
        } else {
          const response = await r.get(mine.base + mine.entry + '?raw')
          expect(await response.text()).toContain(secret)
        }
        expect(
          await p.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBeTruthy()
      }
      await check('private', true)
      await change(p, 'team')
      await check('team', true)
      await change(p, 'private')
      await p.click('#relations [title="문서 암호화 해제"]')
      await expect(p.locator('.vault-pad')).toContainText('비공개 설정은 유지')
      await pin(p)
      await expect(p.locator('#relations [title="문서 암호화"]')).toBeVisible({
        timeout: 15000,
      })
      await check('private', false)
      await change(p, 'team')
      await check('team', false)
      await change(p, 'private')
      if (kind === 'html')
        await expect(p.frameLocator('#preview').locator('h1')).toHaveText(secret)
      await p.click('#relations [title="문서 암호화"]')
      await pin(p)
      await pin(p)
      await p.waitForSelector('#library')
      await p.goto('/d/' + id)
      await pin(p)
      await p.waitForSelector('.access-button')
      await check('private', true)
      if (kind === 'md')
        await expect(p.locator('.wikigent-md')).toContainText(secret)
      else
        await expect(p.frameLocator('#preview').locator('h1')).toHaveText(
          secret,
        )
    },
  )
test('admin database download includes versions and ciphertext, separate restore disables tokens and links', async ({
  page: p,
  request: r,
}) => {
  const a = await login(p),
    b = await member(r, a),
    m = token((await api(r, a, 'token', {})).token)
  const route = 'admin/backup'
  for (const h of [b, m])
    await api(r, h, route, { password: owner.password }, 403)
  await api(r, a, route, { password: 'wrong-login-123' }, 401)
  const doc = await api(r, a, 'docs', {
    title: 'Backup',
    kind: 'md',
    entry: 'index.md',
    files: [sample('index.md', 'saved'), sample('foo.txt', 'nested')],
  })
  await api(r, a, 'docs/' + doc.id + '/share', {
    revision: doc.revision,
    enabled: true,
  })
  await api(r, a, 'review/' + doc.id + '/comments', {
    action: 'add',
    message: 'hello',
    revision: doc.revision + 1,
  })
  const passwordText = 'plain-never-saved-' + randomUUID()
  await p.click('#library .create')
  await p.fill('#new-title', 'Private backup')
  await p.click('[data-visibility=private]')
  await p.click('.encrypt-toggle')
  await p.click('#create-page')
  await pin(p)
  await pin(p)
  await p.click('#actions .mode')
  await p.fill('#source', passwordText)
  await p.click('#actions .primary')
  await p.waitForSelector('.access-button')
  const sealed = p.url().split('/').at(-1)
  await p.click('#settings')
  await p.click('.backup-db')
  await p.fill('#modal input[type=password]', owner.password)
  const download = p.waitForEvent('download')
  await p.click('#modal .primary')
  const file = test.info().outputPath('backup.sqlite')
  await (await download).saveAs(file)
  expect(readFileSync(file).includes(Buffer.from(passwordText))).toBe(false)
  for (const variant of ['copy', '--exact']) {
    const target = test.info().outputPath(variant)
    const clone = () =>
      execFileSync(
        process.execPath,
        [
          'ops/clone-db.mjs',
          file,
          target,
          ...(variant === 'copy' ? [] : [variant]),
        ],
        { stdio: 'pipe' },
      )
    clone()
    expect(clone).toThrow()
    const db = new DatabaseSync(target + '/wikigent.sqlite', { readOnly: true })
    try {
      const one = (sql, ...params) => db.prepare(sql).get(...params)
      expect(one('PRAGMA integrity_check').integrity_check).toBe('ok')
      expect(
        one('SELECT visibility FROM docs WHERE id=?', sealed).visibility,
      ).toBe('private')
      expect(
        one('SELECT revision FROM vaults WHERE doc=?', sealed).revision,
      ).toBeGreaterThan(0)
      expect(
        one('SELECT message FROM md_comments WHERE doc=?', doc.id).message,
      ).toBe('hello')
      expect(
        one('SELECT title FROM md_versions WHERE doc=?', doc.id).title,
      ).toBe('Backup')
      expect(
        Buffer.from(
          one(
            "SELECT content FROM files WHERE doc=? AND path='foo.txt'",
            doc.id,
          ).content,
        ).toString(),
      ).toBe('nested')
      expect(!!one('SELECT share FROM docs WHERE id=?', doc.id).share).toBe(
        variant === '--exact',
      )
      expect(!!one('SELECT count(*) n FROM tokens').n).toBe(
        variant === '--exact',
      )
    } finally {
      db.close()
    }
  }
})

test('already open pages and page search close for the second account', async ({
  browser,
  baseURL,
  request: r,
  page: p,
}) => {
  const a = await login(p)
  await member(r, a)
  const title = 'visibility across tabs ' + randomUUID()
  const d = await api(r, a, 'docs', {
    kind: 'md',
    title,
    entry: 'index.md',
    files: [sample('index.md', 'brief window')],
  })
  const viewer = await browser.newPage({
    baseURL,
    hasTouch: true,
    viewport: { width: 390, height: 815 },
  })
  try {
    await login(viewer, peer)
    await viewer.goto('/d/' + d.id)
    await expect(viewer.locator('.wikigent-md')).toContainText('brief window')
    await viewer.tap('#searchAll')
    await viewer.fill('.search-box input', 'brief')
    await expect(viewer.locator('.result')).toHaveCount(1)
    await api(r, a, 'docs/' + d.id + '/visibility', {
      visibility: 'private',
      revision: d.revision,
    })
    await viewer.bringToFront()
    await expect(viewer.locator('#library')).toBeVisible({ timeout: 14500 })
    await expect(viewer.locator('.search-box')).toBeHidden()
    await expect(viewer.locator('#surface')).toBeEmpty()
    await expect(viewer.locator('#side')).not.toContainText(title)
    await p.reload()
    await p.click('[data-filter=private]')
    await expect(p.locator('#list')).toContainText(title)
    await p.click('#library .create')
    await expect(p.locator('[data-visibility=private]')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  } finally {
    await viewer.close()
  }
})
