import { test, expect } from '@playwright/test'
import { v1Name } from '../compat.mjs'
import { randomUUID } from 'node:crypto'
import { extract, rank } from '../ai/files.mjs'
import { zipSync, strToU8 } from 'fflate'
import { newRecoveryFile, unlockRecoveryFile } from '../ops/recovery-key.mjs'
const auth = (token) => ({ Authorization: 'Bearer ' + token })
const password = 'test-only-12345'
const sample = (path, text) => ({
  path,
  base64: Buffer.from(text).toString('base64'),
})
const check = (c) => {
  if (!c) throw Error('invalid')
}
async function signin(page) {
  await page.goto('/')
  await page.fill('[name=name]', 'admin')
  await page.fill('[name=password]', password)
  await page.click('#signin button')
  await page.waitForSelector('#library')
  return auth(await page.evaluate(() => localStorage.wikigent))
}
test('saved Gemini credentials leave the browser only as an envelope and are scoped to one web account', async ({
  page: p,
  request: r,
}) => {
  const headers = await signin(p)
  const value = 'fake-key-' + randomUUID()
  const signup = 'ai' + randomUUID().slice(0, 8)
  const app = async (path, data, headers) =>
    r.post('/api/' + path, { headers, data })
  const payloads = []
  p.on('request', (req) => {
    if (req.url().includes('/api/'))
      payloads.push(req.url() + (req.postData() || ''))
  })
  if (!(await p.locator('#settings').isVisible())) await p.click('#menu')
  await p.click('#settings')
  await p.click('.ai-settings')
  await p.fill('.ai-panel input[type="text"]', v1Name + ' Gemini')
  await p.fill('.ai-secret', value)
  const registration = p.waitForResponse((r) =>
    r.url().endsWith('/api/ai/keys'),
  )
  await p.click('.ai-add-key')
  const res = await registration
  expect(res.ok()).toBe(true)
  const { id } = await res.json()
  const body = res.request().postDataJSON()
  expect(body.envelope.wrapped).toHaveLength(512)
  expect(payloads.join('')).not.toContain(value)
  expect(
    await p.evaluate(() => JSON.stringify([localStorage, sessionStorage])),
  ).not.toContain(value)
  const status = await (await r.get('/api/ai/settings', { headers })).json()
  expect(status.models[0]).toBe('gemini-3.5-flash-lite')
  expect(status.embedding).toBe('gemini-embedding-2')
  expect(status.dimensions).toBe(768)
  expect(body.label).toBe(v1Name + ' Gemini')
  expect(status.keys[0]).toEqual({ id, usable: true, label: 'Wikigent Gemini' })
  await expect(p.locator('.ai-panel .ai-group strong')).toHaveText(
    'Wikigent Gemini',
  )
  await p.click('#close')
  if (await p.locator('#shade').isVisible())
    await p.click('#shade', {
      position: { x: p.viewportSize().width - 8, y: 80 },
    })
  await p.click('#searchAll')
  await p.click('.ai-launch')
  await expect(p.locator('.ai-key option:checked')).toHaveText(
    'Wikigent Gemini',
  )
  await expect(p.locator('.ai-panel')).not.toContainText(v1Name)
  expect(JSON.stringify(status)).not.toContain(value)
  expect(
    (await app('users', { name: signup, password }, headers)).ok(),
  ).toBeTruthy()
  const peer = auth(
    (await (await app('login', { name: signup, password })).json()).token,
  )
  expect(
    (await (await r.get('/api/ai/settings', { headers: peer })).json()).keys,
  ).toHaveLength(0)
  expect((await r.get('/api/admin/s3', { headers: peer })).status()).toBe(403)
  expect(
    (
      await app(
        'ai/test',
        { key: id, lang: 'ko', model: status.models[0] },
        peer,
      )
    ).status(),
  ).toBe(403)
  const mcp = auth((await (await app('token', {}, headers)).json()).token)
  expect((await r.get('/api/ai/settings', { headers: mcp })).status()).toBe(403)
  expect((await r.get('/api/admin/s3', { headers: mcp })).status()).toBe(403)
  expect((await r.get('/api/ai/coverage', { headers: mcp })).status()).toBe(403)
  expect((await app('ai/watch', {}, mcp)).status()).toBe(403)
  expect((await app('ai/query', { mode: 'ask' }, mcp)).status()).toBe(400)
  for (const override of [
    { key: id },
    { model: status.models[1] },
    { sources: [randomUUID()] },
  ]) {
    expect(
      (
        await app(
          'ai/query',
          { mode: 'ask', query: 'sample', ...override },
          mcp,
        )
      ).status(),
    ).toBe(400)
  }
  expect((await app('ai/index', {}, mcp)).status()).toBe(403)
  expect((await app('ai/forget', {}, mcp)).status()).toBe(403)
  const hidden = await (
    await app(
      'docs',
      {
        title: 'Private QA',
        kind: 'md',
        entry: 'index.md',
        visibility: 'private',
        files: [sample('index.md', 'Private')],
      },
      headers,
    )
  ).json()
  expect(
    (
      await app(
        'ai/query',
        { mode: 'ask', query: 'sample', doc: hidden.id },
        mcp,
      )
    ).status(),
  ).toBe(404)
  const snapshot = await app('admin/backup', { password }, headers)
  expect(snapshot.ok()).toBe(true)
  expect((await snapshot.body()).includes(Buffer.from(value))).toBe(false)
  await app('ai/remove', { id }, headers)
})
test('source panel uploads a versioned attachment without sending the file to Gemini, blocks private indexing', async ({
  page: p,
  request: r,
}) => {
  const headers = await signin(p)
  const fresh = await r.post('/api/docs', {
    headers,
    data: {
      kind: 'md',
      title: 'QA',
      entry: 'index.md',
      visibility: 'private',
      files: [sample('index.md', 'Page body')],
    },
  })
  const doc = await fresh.json()
  const requests = []
  p.on('request', (r) => {
    if (r.url().includes('/api/ai/')) requests.push(r.url())
  })
  await p.setViewportSize({ width: 375, height: 780 })
  await p.goto('/d/' + doc.id)
  await p.click('.sources-open')
  const file = p.waitForEvent('filechooser')
  await p.click('.ai-upload')
  await (
    await file
  ).setFiles({
    name: 'sample.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('a,b\n1,2'),
  })
  await expect(p.locator('.ai-source')).toHaveCount(2)
  expect(requests).toHaveLength(0)
  const latest = await (await r.get('/api/docs/' + doc.id, { headers })).json()
  expect(latest.revision).toBeGreaterThan(doc.revision)
  expect(latest.files.some((f) => f.path === 'attachments/sample.csv')).toBe(
    true,
  )
  expect(
    (
      await r.post('/api/ai/files', { headers, data: { doc: doc.id } })
    ).status(),
  ).toBe(403)
  await expect(p.locator('.ai-index')).toHaveCount(0)
  expect(
    await p.locator('#modal').evaluate((e) => e.scrollWidth <= e.clientWidth),
  ).toBeTruthy()
  p.once('dialog', (d) => d.accept())
  await p.click('.ai-source .danger')
  await expect(p.locator('.ai-source')).toHaveCount(1)
  const versions = await (
    await r.get('/api/review/' + doc.id + '/versions', { headers })
  ).json()
  expect(JSON.stringify(versions)).toContain(String(latest.revision))
})
test('partial secrets, comments and scripts stay out of text analysis and OOXML uses text only', () => {
  const text = extract(
    'a.md',
    Buffer.from(
      'public\n> ```wikigent-encrypted\n> WC1:FILTER\n> hidden\n> ```\n<!-- [CC]FILTER[/CC] -->\nvisible',
    ),
    check,
  ).text
  expect(text).toContain('visible')
  expect(text).not.toMatch(/hidden|FILTER|encrypted/)
  expect(
    extract('a.html', Buffer.from('<script>FILTER</script><p>OK</p>'), check)
      .text,
  ).toBe('OK')
  const docx = zipSync({
    'word/document.xml': strToU8('<w:p><w:t>업무</w:t></w:p>'),
    'word/settings.xml': strToU8('FILTER'),
  })
  const plain = extract('a.docx', docx, check).text
  expect(plain).toContain('업무')
  expect(plain).not.toContain('FILTER')
  const rows = ['index.md', 'attachments/notes.csv'].map((path, i) => ({
    title: '문서',
    text: i ? '과수원' : '정전',
    location: '',
    path,
    vector: i ? [0, 1] : [1, 0],
  }))
  expect(
    rank(rows, 'How do we keep it cold during a blackout?', [1, 0], false)[0]
      .path,
  ).toBe('index.md')
  expect(rank(rows, '정전', null, false)[0].path).toBe('index.md')
})
test('recovery key requires the original password and authenticated file', async () => {
  const bytes = await newRecoveryFile(password)
  expect((await unlockRecoveryFile(bytes, password)).length).toBe(64)
  await expect(unlockRecoveryFile(bytes, password + 'wrong')).rejects.toThrow()
  bytes[46] ^= 1
  await expect(unlockRecoveryFile(bytes, password)).rejects.toThrow()
})
