import { test, expect } from '@playwright/test'
import { checkReview } from '../ops/review-check.mjs'
test('Markdown review across two users, version comparison and file restore', async ({
  browser,
  baseURL,
  browserName,
}) => {
  test.setTimeout(80000)
  await checkReview(browser, {
    baseURL,
    owner: ['admin', 'test-only-12345'],
    peer: ['review_' + browserName, 'peer-only-12345'],
    createPeer: true,
    evidence: process.env.WIKICREW_REVIEW_EVIDENCE,
  })
})
test('comments and versions are private, tamper-resistant and Markdown-only', async ({
  page,
  request,
}) => {
  const password = 'test-only-12345'
  const headers = {
    Authorization:
      'Bearer ' +
      (
        await (
          await request.post('/api/login', {
            data: { name: 'admin', password },
          })
        ).json()
      ).token,
  }
  const create = async (kind, entry) =>
    (
      await (
        await request.post('/api/docs', {
          headers,
          data: {
            title: 'Review boundaries',
            entry,
            kind,
            files: [
              {
                path: entry,
                base64: Buffer.from('Visible content').toString('base64'),
              },
            ],
          },
        })
      ).json()
    ).id
  const html = await create('html', 'demo.html')
  const id = await create('md', 'demo.md')
  const extra = await create('md', 'other.markdown')
  const review = (x) => '/api/review/' + x
  const comments = (x) => review(x) + '/comments'
  const post = (x, data) => request.post(comments(x), { headers, data })
  const data = {
    action: 'add',
    message: 'private note <img src=x onerror=alert(1)>',
    revision: 1,
  }
  expect((await post(html, data)).status()).toBe(404)
  expect(
    (await request.get(review(html) + '/versions', { headers })).status(),
  ).toBe(404)
  expect((await post(id, { ...data, author: 'someoneElse' })).status()).toBe(
    400,
  )
  const created = (await (await post(id, data)).json())[0]
  expect(created.author).toBe('admin')
  expect(
    (
      await post(extra, {
        action: 'reply',
        id: created.id,
        message: 'cross-document',
      })
    ).status(),
  ).toBe(404)
  expect(
    (
      await post(id, {
        action: 'reply',
        id: created.id,
        message: 'Another opinion',
      })
    ).ok(),
  ).toBeTruthy()
  const removed = await (
    await post(id, { action: 'delete', id: created.id })
  ).json()
  expect(removed.map((x) => x.message)).toEqual(['', 'Another opinion'])
  expect((await post(id, data)).ok()).toBeTruthy()
  const path = '/api/docs/' + id
  const share = await (
    await request.post(path + '/share', {
      headers,
      data: { revision: 1, enabled: true },
    })
  ).json()
  await page.goto('/s/' + share.share)
  await expect(page.locator('.wikicrew-md')).toContainText('Visible content')
  await expect(
    page.locator('.review-comments,.review-history,.review-panel'),
  ).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText('private note')
  expect((await request.get(comments(id))).status()).toBe(401)
  expect((await request.get(review(id) + '/versions/1')).status()).toBe(401)
  const pub = await (await request.get('/api/public/' + share.share)).json()
  expect(pub.files.map((f) => f.path)).toEqual(['demo.md'])
  expect(await (await request.get(pub.base + pub.entry + '?raw')).text()).toBe(
    'Visible content',
  )
  expect((await post(id, data)).status()).toBe(409)
  await page.goto('/')
  await page.fill('[name=name]', 'admin')
  await page.fill('[name=password]', password)
  await page.click('#signin button')
  await page.waitForSelector('#library')
  await page.goto('/d/' + id)
  await page.click('#relations [title="댓글"]')
  await expect(page.locator('.review-list')).toContainText(data.message)
  await expect(page.locator('.review-panel img')).toHaveCount(0)
  await page.goto('/d/' + html)
  await page.waitForSelector('#actions [title="편집"]')
  await expect(
    page.locator('.review-comments,.review-history,.review-panel'),
  ).toHaveCount(0)
  expect(
    (await request.delete(path, { headers, data: { revision: 2 } })).ok(),
  ).toBeTruthy()
  expect(
    (await request.get(review(id) + '/versions', { headers })).status(),
  ).toBe(404)
})
test('a blank Markdown version and an empty attachment can be restored', async ({
  request,
}) => {
  const { token } = await (
    await request.post('/api/login', {
      data: { name: 'admin', password: 'test-only-12345' },
    })
  ).json()
  const headers = { Authorization: 'Bearer ' + token }
  const response = await request.post('/api/docs', {
    headers,
    data: {
      title: 'Empty document',
      kind: 'md',
      entry: 'empty.md',
      files: [
        { path: 'empty.md', base64: '' },
        { path: 'files/empty.csv', base64: '' },
      ],
    },
  })
  expect(response.status()).toBe(200)
  const { id } = await response.json()
  const path = '/api/review/' + id + '/versions/1'
  expect((await (await request.get(path, { headers })).json()).text).toBe('')
  expect(
    (
      await request.put('/api/docs/' + id, {
        headers,
        data: {
          revision: 1,
          files: [{ path: 'empty.md', base64: 'YQ==' }],
          remove: ['files/empty.csv'],
        },
      })
    ).status(),
  ).toBe(200)
  expect(
    (
      await request.post(path, {
        headers,
        data: { action: 'restore', revision: 2 },
      })
    ).status(),
  ).toBe(200)
  const d = await (await request.get('/api/docs/' + id, { headers })).json()
  expect(d.files.map((f) => f.size)).toEqual([0, 0])
  expect(await (await request.get(d.base + 'empty.md?raw')).text()).toBe('')
})
