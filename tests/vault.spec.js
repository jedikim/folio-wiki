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
      'Bearer ' + (await page.evaluate(() => localStorage.wikigent)),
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
  await expect(p.locator('.wikigent-md')).toContainText('Private Final')
  await p.click('#relations [title="버전 기록"]')
  await p.click('#modal summary')
  await expect(p.locator('#modal details')).toContainText('private note 748')
  await expect(p.locator('#modal details')).toContainText('a late reply')
  await p.locator('#modal .filelist button').last().click()
  await expect(p.locator('.secure-preview')).toContainText('Private Draft')
  p.once('dialog', (dialog) => dialog.accept())
  await p.click('#modal .primary')
  await expect(p.locator('.wikigent-md')).toContainText('Private Draft')
  await p.reload()
  await pin(p)
  await expect(p.locator('.wikigent-md')).toContainText('Private Draft')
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
  await p.click('#searchAll')
  await p.fill('.search-box input', secret)
  await expect(p.locator('.search-box .result mark')).toHaveText(secret)
  await p.fill('.search-box input', 'rgb(2, 4, 6)')
  await expect(p.locator('.search-box [aria-live=polite]')).toHaveText(
    '검색 결과가 없습니다',
  )
  await p.click('#close')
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

test('remove Markdown encryption restores the same page, comments, versions, tags and attachments atomically', async ({
  page: p,
  request: r,
  browserName,
}) => {
  test.setTimeout(65000)
  const headers = await login(p)
  const post = async (path, data) => {
    const reply = await r.post('/api/' + path, { headers, data })
    expect(reply.status(), path).toBe(200)
    return reply.json()
  }
  const prior = await post('docs', {
    kind: 'md',
    title: 'Archive ' + browserName,
    entry: 'folder/doc.md',
    files: [
      sample('folder/doc.md', 'Text in first version'),
      sample('folder/blank.txt', ''),
      sample('folder/old.txt', 'old attachment'),
    ],
  })
  const endpoint = 'docs/' + prior.id
  const share = await post(endpoint + '/share', { revision: 1, enabled: true })
  const latest = await (
    await r.put('/api/' + endpoint, {
      headers,
      data: {
        revision: share.revision,
        remove: ['folder/old.txt'],
        files: [
          sample('folder/doc.md', 'Text in second version'),
          sample('folder/now.bin', 'abc\0xyz'),
        ],
      },
    })
  ).json()
  const review = 'review/' + prior.id + '/'
  const [note] = await post(review + 'comments', {
    action: 'add',
    message: 'remember this',
    revision: latest.revision,
    anchor: {
      quote: 'second',
      before: 'Text in ',
      after: ' version',
      offset: 8,
    },
  })
  await post(review + 'comments', {
    action: 'reply',
    message: 'got it',
    id: note.id,
  })
  await p.goto('/d/' + prior.id)
  await p.click('#relations [title="문서 암호화"]')
  await pin(p)
  await pin(p)
  await p.waitForSelector('#library')
  const vault = 'vault/' + prior.id
  const read = async (path) => (await r.get('/api/' + path, { headers })).json()
  const sealed = await read(endpoint)
  const changed = await post('tags', {
    id: prior.id,
    tags: ['Restored'],
    revision: sealed.revision,
  })
  await p.goto('/d/' + prior.id)
  await pin(p)
  await expect(p.locator('.wikigent-md')).toContainText('second version')
  const remove = '#relations [title="문서 암호화 해제"]'
  await p.click(remove)
  await expect(p.locator('.vault-pad')).toContainText('평문')
  await p.fill('.vault-pad input', 'BadPass999')
  for (const n of '0096') await p.click('.vault-pad [data-digit="' + n + '"]')
  await p.click('.vault-pad .primary')
  await expect(p.locator('.vault-pad .vault-error')).not.toBeEmpty()
  expect((await read(endpoint)).kind).toBe('sealed')
  const mcp = { Authorization: 'Bearer ' + (await post('token', {})).token }
  const url = '/api/' + vault + '/decrypt'
  const rejected = []
  await p.route('**' + url, async (route) => {
    const body = route.request().postDataJSON()
    for (const [auth, data] of [
      [mcp, body],
      [headers, { ...body, revision: sealed.revision }],
      [headers, { ...body, blobs: body.blobs.slice(1) }],
      [
        headers,
        {
          ...body,
          comments: body.comments.map((c) => ({ ...c, author: 'bogus' })),
        },
      ],
    ]) {
      const res = await r.post(url, { headers: auth, data })
      rejected.push(res.status())
    }
    await route.continue()
  })
  await pin(p)
  await expect(p.locator('.vault-pad')).toHaveCount(0, { timeout: 12000 })
  await expect(p.locator('#relations [title="문서 암호화"]')).toBeVisible()
  expect(rejected).toEqual([403, 409, 409, 409])
  const doc = await read(endpoint)
  expect(doc).toMatchObject({
    kind: 'md',
    id: prior.id,
    revision: changed.revision + 1,
    tags: ['Restored'],
    share: null,
  })
  expect((await r.get('/api/' + vault, { headers })).status()).toBe(404)
  expect((await r.get('/api/public/' + share.share)).status()).toBe(404)
  expect((await r.get(share.base + prior.entry)).status()).toBe(404)
  expect(await (await r.get(doc.base + 'folder/now.bin?raw')).body()).toEqual(
    Buffer.from('abc\0xyz'),
  )
  const rows = await read(review + 'comments')
  expect(rows).toHaveLength(2)
  expect(rows[1].parent).toBe(note.id)
  expect((await read(review + 'source')).source).toContain('remember this')
  expect((await read(review + 'versions/1')).text).toBe('Text in first version')
  expect((await read(review + 'versions')).length).toBeGreaterThanOrEqual(4)
  await p.reload()
  await expect(p.locator('.wikigent-md')).toContainText('second version')
  await post(review + 'versions/1', {
    action: 'restore',
    revision: doc.revision,
  })
  const restored = await read(endpoint)
  expect(await (await r.get(restored.base + 'folder/old.txt?raw')).text()).toBe(
    'old attachment',
  )
})

test('current page stays separate from other titles, sibling files, and tags and can jump between matches', async ({
  page: p,
  request: r,
}) => {
  const headers = await login(p)
  const create = async (title, text) => {
    const resp = await r.post('/api/docs', {
      headers,
      data: {
        title,
        kind: 'md',
        entry: 'index.md',
        files: [
          sample('index.md', text),
          sample('other.txt', 'Sibling text 817'),
        ],
      },
    })
    expect(resp.ok()).toBeTruthy()
    return resp.json()
  }
  await create('Only in the library 817', 'Another page')
  const d = await create(
    'Search within 817',
    '# 오늘의 회의\n\n오늘의 **회의** #오늘817\n\n마지막 문장',
  )
  await p.goto('/d/' + d.id)
  await expect(p.locator('.wikigent-md')).toContainText('마지막 문장')
  const searches = []
  p.on('request', (req) => {
    if (req.url().endsWith('/api/find')) searches.push(req.postDataJSON().query)
  })
  await p.click('#searchAll')
  const input = p.locator('.search-box input')
  const scope = p.locator('[data-scope=local]')
  const rows = p.locator('.search-box .result')
  await expect(scope).toHaveAttribute('aria-pressed', 'true')
  for (const term of [
    'Only in the library 817',
    'Sibling text 817',
    'other.txt',
  ]) {
    await input.fill(term)
    await expect(p.locator('.search-box [aria-live=polite]')).toHaveText(
      '검색 결과가 없습니다',
    )
  }
  await input.fill('Search within')
  await expect(rows).toHaveCount(1)
  await input.fill('#오늘817')
  await expect(rows.locator('mark')).toHaveText('#오늘817')
  await expect(scope).toHaveAttribute('aria-pressed', 'true')
  await input.fill('오늘의 회의')
  await expect(rows).toHaveCount(2)
  await input.press('ArrowDown')
  await input.press('Enter')
  await expect(p.locator('.search-box')).toBeHidden()
  await expect
    .poll(() =>
      p.evaluate(() => {
        const range =
          CSS.highlights?.get('wikigent-search')?.values().next().value ??
          getSelection().getRangeAt(0)
        return (
          range.startContainer.parentElement.tagName + ' ' + range.toString()
        )
      }),
    )
    .toBe('P 오늘의 회의')
  await p.click('#actions .primary')
  await p.click('#actions .mode')
  await p.fill('#source', 'New unsaved phrase 817')
  await p.click('#searchAll')
  await input.fill('unsaved phrase')
  await expect(rows.locator('mark')).toHaveText('unsaved phrase')
  await rows.first().click()
  expect(
    await p
      .locator('#source')
      .evaluate((s) => s.value.slice(s.selectionStart, s.selectionEnd)),
  ).toBe('unsaved phrase')
  expect(searches).toEqual([])
  await p.click('#searchAll')
  await input.fill('Only in the library 817')
  await p.click('[data-scope=all]')
  await expect(input).toHaveValue('')
  await input.fill('Sibling text 817')
  await expect(rows).toHaveCount(2)
  expect(searches).toEqual(['sibling text 817'])
})
