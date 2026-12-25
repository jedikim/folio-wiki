import { test, expect } from '@playwright/test'
import { checkVault } from '../ops/vault-check.mjs'

const owner = ['admin', 'test-only-12345']
for (const mobile of [false, true])
  test(
    'protected documents ' + (mobile ? 'touch' : 'desktop'),
    async ({ browser, baseURL }) => {
      test.setTimeout(70000)
      await checkVault(browser, {
        baseURL,
        owner,
        mobile,
        language: mobile ? 'en' : 'ko',
        evidence: process.env.VAULT_SHOTS
          ? '.cache/evidence/test10-' + (mobile ? 'mobile' : 'desktop')
          : undefined,
      })
    },
  )

const sample = (path, text) => ({
  path,
  base64: Buffer.from(text).toString('base64'),
})
async function login(page) {
  await page.goto('/')
  await page.fill('[name=name]', owner[0])
  await page.fill('[name=password]', owner[1])
  await page.click('#signin button')
  await page.waitForSelector('#library')
  return {
    Authorization:
      'Bearer ' + (await page.evaluate(() => localStorage.wikicrew)),
  }
}
async function pin(p) {
  await p.fill('.vault-pad input', 'Ab03한글cde!')
  for (const n of '0096') await p.click('.vault-pad [data-digit="' + n + '"]')
  await p.click('.vault-pad .primary')
}
test('all files and hashtags, convert without losing versions, reject plaintext writes, revoked shares, old tickets, MCP and stale comments', async ({
  page: p,
  request: r,
  browserName,
}) => {
  test.setTimeout(90000)
  const headers = await login(p)
  const title = 'Search conversion ' + browserName
  const post = async (path, data) => {
    const res = await r.post('/api/' + path, { headers, data })
    expect(res.status(), path).toBe(200)
    return res.json()
  }
  const d = await post('docs', {
    title,
    kind: 'md',
    entry: 'a.md',
    files: [
      sample('a.md', 'Private Draft 962'),
      sample('sub/비공개.txt', 'Page Alpha 550'),
      sample('archive/다른.bin', '\0binary sample'),
    ],
  })
  const url = 'docs/' + d.id
  const share = await post(url + '/share', {
    revision: d.revision,
    enabled: true,
  })
  const changed = await r.put('/api/' + url, {
    headers,
    data: {
      revision: share.revision,
      files: [
        sample(
          'a.md',
          'Private Final 014\n\n![test](hidden.png)\n\n![net](https://example.invalid/external.png)',
        ),
      ],
    },
  })
  expect(changed.ok()).toBeTruthy()
  const current = await changed.json()
  const review = 'review/' + d.id + '/'
  await post(review + 'comments', {
    action: 'add',
    message: 'private note 748',
    revision: current.revision,
  })
  await p.reload()
  await p.click('#searchAll')
  const input = p.locator('.search-box input')
  const results = p.locator('.result').filter({ hasText: title })
  for (const term of ['page alpha', '비공개.TXT', '다른.bin']) {
    await input.fill(term)
    await expect(results).toHaveCount(1)
    await expect(results.locator('.result-path')).toContainText(
      term === '다른.bin' ? 'archive/다른.bin' : 'sub/비공개.txt',
    )
  }
  await input.fill('Page Alpha 550')
  await expect(results).toContainText('Page Alpha 550')
  await results.click()
  await p.click('#tagBar .tag-add')
  await p.fill('#modal input', '#Page #searchTag #SEARCHTAG')
  await p.click('#modal .primary')
  await expect(p.locator('#tagBar .tag')).toHaveCount(2)
  await p.click('#tagBar .tag:first-child')
  await expect(results).toHaveCount(1)
  await input.fill('PAGE #searchTag')
  await expect(results).toHaveCount(1)
  await input.fill('page alph')
  await expect(results).toHaveCount(0)
  await p.click('#close')
  const info = await (await r.get('/api/' + url, { headers })).json()
  const before = await (
    await r.get('/api/vault/' + d.id + '/prepare', { headers })
  ).json()
  await post(review + 'comments', {
    action: 'add',
    message: 'a late reply',
    revision: info.revision,
  })
  let prevented = false
  await p.route('**/api/vault/' + d.id, async (route) => {
    const data = route.request().postDataJSON()
    const reply = await r.post('/api/vault/' + d.id, {
      headers,
      data: { ...data, stamp: before.stamp },
    })
    prevented = reply.status() === 409
    await route.continue()
  })
  const leaks = []
  p.on('request', (req) => {
    if (
      req.url().includes('example.invalid') ||
      /Private Draft|Private Final|a late reply|hidden.png|sub\/|Ab03/.test(
        req.postData() ?? '',
      )
    )
      leaks.push('leak')
  })
  await p.click('#relations [title="문서 암호화"]')
  await pin(p)
  await pin(p)
  await p.waitForSelector('#library')
  expect(prevented).toBe(true)
  const locked = await (await r.get('/api/' + url, { headers })).json()
  expect(locked.kind).toBe('sealed')
  expect(locked.tags).toEqual(['Page', 'searchTag'])
  for (const route of [
    share.base + 'a.md',
    '/api/public/' + share.share,
    '/api/' + review + 'source',
    '/api/' + review + 'versions',
    '/api/' + review + 'comments',
  ])
    expect((await r.get(route, { headers })).status()).toBe(404)
  for (const term of ['Private Final', 'Page Alpha', '다른.bin', '비공개.txt'])
    expect(await post('find', { query: term })).not.toContain(d.id)
  expect(await post('find', { query: '#page' })).toContain(d.id)
  const mcp = { Authorization: 'Bearer ' + (await post('token', {})).token }
  expect((await r.get('/api/' + url, { headers: mcp })).status()).toBe(403)
  expect((await r.get('/api/vault/' + d.id, { headers: mcp })).status()).toBe(
    403,
  )
  expect(
    (
      await r.put('/api/' + url, {
        headers,
        data: {
          revision: locked.revision,
          files: [sample('a.md', 'unsafewrite')],
        },
      })
    ).status(),
  ).toBe(403)
  expect(
    (
      await r.post('/api/' + url + '/share', {
        headers,
        data: { revision: locked.revision, enabled: true },
      })
    ).status(),
  ).toBe(403)
  await p.goto('/d/' + d.id)
  await pin(p)
  await expect(p.locator('.wikicrew-md')).toContainText('Private Final')
  await p.click('#relations [title="버전 기록"]')
  await p.click('#modal summary')
  await expect(p.locator('#modal details')).toContainText('private note 748')
  await expect(p.locator('#modal details')).toContainText('a late reply')
  await p.locator('#modal .filelist button').last().click()
  await expect(p.locator('.secure-preview')).toContainText('Private Draft')
  p.once('dialog', (dialog) => dialog.accept())
  await p.click('#modal .primary')
  await expect(p.locator('.wikicrew-md')).toContainText('Private Draft')
  await p.reload()
  await pin(p)
  await expect(p.locator('.wikicrew-md')).toContainText('Private Draft')
  expect(leaks).toEqual([])
})
test('encrypted HTML import stays offline and renders only local static content', async ({
  page: p,
}) => {
  const headers = await login(p)
  const leaked = []
  const secret = 'hidden-html-data-5326'
  p.on('request', (r) => {
    if (r.url().includes('example.invalid') || r.postData()?.includes(secret))
      leaked.push('leak')
  })
  await p.click('#library .import')
  const files = p.waitForEvent('filechooser')
  await p.click('[title="파일 선택"]')
  await (
    await files
  ).setFiles([
    {
      name: 'index.html',
      mimeType: 'text/html',
      buffer: Buffer.from(
        '<link rel="stylesheet" href="./main.css"><h1>' +
          secret +
          '</h1><img src="https://example.invalid/abc"><script>document.body.textContent="Bad"</script>',
      ),
    },
    {
      name: 'main.css',
      mimeType: 'text/css',
      buffer: Buffer.from('h1{color:rgb(2, 4, 6)}'),
    },
  ])
  await p.click('[title="암호화하여 가져오기"]')
  await pin(p)
  await pin(p)
  const h = p.frameLocator('#preview').locator('h1')
  await expect(h).toHaveText(secret)
  await expect(h).toHaveCSS('color', 'rgb(2, 4, 6)')
  await p.click('#actions .primary')
  await expect(p.locator('#source')).toHaveValue(new RegExp(secret))
  await p.fill('#source', '<h1>' + secret + ' 2</h1>')
  await p.click('#actions .primary')
  await expect(h).toHaveText(secret + ' 2')
  await p.reload()
  await pin(p)
  await expect(h).toHaveText(secret + ' 2')
  expect(leaked).toEqual([])
})
