// UI checks use two isolated login sessions. Only remove the randomly named
// fixture created by this run, and never place review text in a public link.
import { expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
const file = (path, text) => ({
  path,
  base64: Buffer.from(text).toString('base64'),
})
export async function checkReview(
  browser,
  { baseURL, owner, peer, createPeer = false, evidence },
) {
  const a = await browser.newPage({
    baseURL,
    viewport: { width: 1400, height: 880 },
  })
  const b = await browser.newPage({
    baseURL,
    viewport: { width: 1320, height: 850 },
  })
  const title = '문서 검토 · ' + randomUUID().slice(0, 8)
  const text =
    '# 출시 준비\n\n공개 전 **화면 문구**를 확인합니다.\n\n- [ ] 안내 메일 검토\n- [x] 테스트 환경 확인\n'
  const errors = []
  const login = async (p, [name, password]) => {
    p.on('pageerror', (e) => errors.push(e.message.slice(0, 80)))
    p.setDefaultTimeout(10000)
    await p.goto('/')
    await p.fill('[name=name]', name)
    await p.fill('[name=password]', password)
    await p.click('#signin button')
    await p.waitForSelector('#library')
    return {
      Authorization:
        'Bearer ' + (await p.evaluate(() => localStorage.wikigent)),
    }
  }
  const panel = (p) => p.locator('.review-panel')
  const submit = async (p, value) => {
    await panel(p).locator('textarea').fill(value)
    await panel(p).locator('[title="등록"]').click()
    await expect(
      panel(p).locator('.review-note').filter({ hasText: value }),
    ).toBeVisible()
  }
  const toggle = async (p) => p.click('#relations [title="댓글"]')
  const close = async (p) => panel(p).locator('[title="닫기"]').click()
  let id, headers, other
  try {
    headers = await login(a, owner)
    if (createPeer)
      expect(
        (
          await a.request.post('/api/users', {
            headers,
            data: { name: peer[0], password: peer[1] },
          })
        ).ok(),
      ).toBeTruthy()
    other = await login(b, peer)
    const created = await a.request.post('/api/docs', {
      headers,
      data: {
        kind: 'md',
        title,
        entry: 'intro.md',
        files: [file('intro.md', text), file('assets/note.txt', 'attached-v1')],
      },
    })
    expect(created.status()).toBe(200)
    id = (await created.json()).id
    const docs = '/api/docs/' + id,
      base = '/api/review/' + id + '/'
    const metadata = async () => (await a.request.get(docs, { headers })).json()
    const source = async (path) =>
      (await a.request.get((await metadata()).base + path + '?raw')).text()
    await Promise.all([a, b].map((p) => p.goto('/d/' + id)))
    await expect(b.locator('#relations [title="댓글"]')).toBeVisible()
    await expect(b.locator('#relations [title="버전 기록"]')).toHaveCount(0)
    await b
      .locator('.wikigent-md strong')
      .first()
      .evaluate((node) => {
        const r = document.createRange()
        r.selectNodeContents(node)
        const s = window.getSelection()
        s.removeAllRanges()
        s.addRange(r)
      })
    await b.click('.quote-action')
    await expect(panel(b).locator('.review-context')).toContainText('화면 문구')
    await submit(b, '첫 화면의 안내 문구도 확인해 주세요.')
    await expect(panel(b).locator('.review-quote')).toHaveText('화면 문구')
    const thread = await panel(b).locator('article').getAttribute('data-thread')
    await toggle(a)
    await expect(panel(a)).toContainText(peer[0])
    await panel(a).locator('[title="답글"]').click()
    await submit(a, '확인했습니다. 수정 후 다시 공유할게요.')
    await expect(panel(b)).toContainText('확인했습니다.', { timeout: 7500 })
    await panel(a).locator('.review-quote').click()
    if (evidence)
      await a.locator('#desk').screenshot({ path: evidence + '-doc.png' })
    if (evidence)
      await panel(a).screenshot({ path: evidence + '-comments.png' })
    await panel(a).locator('[title="해결"]').click()
    await expect(panel(a).locator('article')).toHaveCount(0)
    await panel(a).locator('[title="해결됨"]').click()
    await expect(panel(a).locator('.review-quote')).toBeEnabled()
    await panel(a).locator('[title="다시 열기"]').click()
    await panel(a).locator('[title="미해결"]').click()
    await submit(a, '일정은 내일 확정합니다.')
    await panel(a)
      .locator('article')
      .last()
      .locator('[title="댓글 수정"]')
      .click()
    await submit(a, '일정은 오늘 확정합니다.')
    a.once('dialog', (d) => d.accept())
    await panel(a)
      .locator('article')
      .last()
      .locator('[title="댓글 삭제"]')
      .click()
    await expect(panel(a).locator('article')).toHaveCount(1)
    await close(a)
    expect(await source('intro.md')).toBe(text)
    expect((await metadata()).revision).toBe(1)
    expect(
      (
        await a.request.post(base + 'comments', {
          headers,
          data: { action: 'delete', id: thread },
        })
      ).status(),
    ).toBe(403)
    expect(
      (await b.request.get(base + 'versions', { headers: other })).status(),
    ).toBe(403)
    expect(
      (
        await b.request.post(base + 'versions/1', {
          headers: other,
          data: { action: 'restore', revision: 1 },
        })
      ).status(),
    ).toBe(403)
    expect((await b.request.get(base + 'comments')).status()).toBe(401)
    console.log(
      'Quoted thread, two accounts, reply, resolve, reopen, edit, delete and unchanged Markdown passed',
    )
    await a.click('#actions [title="편집"]')
    await a.click('#actions [title="원문"]')
    await a.fill('#source', '새 단락입니다.\n\n' + text)
    await a.click('#actions [title="저장"]')
    await a.waitForSelector('#actions [title="편집"]')
    await toggle(a)
    await expect(panel(a).locator('.review-quote')).toBeEnabled()
    await close(a)
    const replace = await a.request.put(docs, {
      headers,
      data: {
        revision: 2,
        title,
        files: [
          file('intro.md', '# 출시 준비\n\n일정을 확정했습니다.\n'),
          file('assets/extra.txt', 'new file'),
        ],
        remove: ['assets/note.txt'],
      },
    })
    expect(replace.status()).toBe(200)
    await a.reload()
    await toggle(a)
    await expect(panel(a)).toContainText('원문 위치를 찾을 수 없습니다.')
    await close(a)
    await a.click('#relations [title="버전 기록"]')
    await expect(panel(a).locator('.review-version')).toHaveCount(3)
    await panel(a)
      .locator('.review-version')
      .last()
      .locator('button')
      .first()
      .click()
    await expect(panel(a).locator('.removed')).toContainText('화면 문구')
    await expect(panel(a).locator('.added')).toContainText('일정을 확정')
    if (evidence) await panel(a).screenshot({ path: evidence + '-history.png' })
    expect(
      (
        await a.request.post(base + 'versions/1', {
          headers,
          data: { action: 'restore', revision: 2 },
        })
      ).status(),
    ).toBe(409)
    a.once('dialog', (d) => d.accept())
    await panel(a).locator('[title="이 버전으로 복원"]').click()
    await expect(a.locator('#meta')).toContainText('v4')
    expect(await source('intro.md')).toBe(text)
    expect(await source('assets/note.txt')).toBe('attached-v1')
    expect((await metadata()).files.map((f) => f.path)).toEqual([
      'assets/note.txt',
      'intro.md',
    ])
    expect(
      (await (await a.request.get(base + 'versions/3', { headers })).json())
        .text,
    ).toContain('일정을 확정')
    expect(
      (await (await a.request.get(base + 'versions', { headers })).json())
        .length,
    ).toBe(4)
    await toggle(a)
    await expect(panel(a)).toContainText('확인했습니다.')
    await expect(panel(a).locator('.review-quote')).toBeEnabled()
    await close(a)
    await b.setViewportSize({ width: 375, height: 760 })
    await b.reload()
    await toggle(b)
    await expect(panel(b)).toContainText('확인했습니다.')
    expect(
      await b.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(375)
    if (evidence) await b.screenshot({ path: evidence + '-mobile.png' })
    await close(b)
    await b.selectOption('#side select', 'en', { force: true })
    await expect(b.locator('#relations [title="Comments"]')).toBeVisible()
    console.log(
      'Re-anchoring, missing quote, diff, stale restore guard, attachment restoration, mobile and English passed',
    )
    expect(errors).toEqual([])
  } finally {
    if (id && headers) {
      const path = '/api/docs/' + id
      const d = await (await a.request.get(path, { headers })).json()
      if (d.owner === owner[0] && d.title === title)
        expect(
          (
            await a.request.delete(path, {
              headers,
              data: { revision: d.revision },
            })
          ).ok(),
        ).toBeTruthy()
    }
    for (const [p, h] of [
      [a, headers],
      [b, other],
    ]) {
      if (h) await p.request.post('/api/logout', { headers: h, data: {} })
      await p.close()
    }
  }
}
