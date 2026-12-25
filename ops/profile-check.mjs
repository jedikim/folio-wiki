import { expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'

export async function checkProfiles(
  browser,
  { baseURL, owner, peer, createPeer = false, evidence },
) {
  const options = { baseURL, viewport: { width: 1370, height: 860 } }
  const a = await browser.newPage(options),
    b = await browser.newPage(options)
  const errors = []
  const title = '프로필 확인 · ' + randomUUID().slice(0, 8)
  const name = '서윤 Kim',
    full = name + ' (@' + peer[0] + ')'
  const login = async (p, [id, password]) => {
    p.setDefaultTimeout(10000)
    p.on('pageerror', (e) => errors.push(e.message))
    await p.goto('/')
    await p.fill('[name=name]', id)
    await p.fill('[name=password]', password)
    await p.click('#signin button')
    await p.waitForSelector('#library')
    return {
      Authorization:
        'Bearer ' + (await p.evaluate(() => localStorage.wikicrew)),
    }
  }
  const button = (page, label) =>
    page.locator('dialog button[title="' + label + '"]').click()
  async function edit(page, value, id) {
    await page.click('#settings')
    await button(page, '이름 변경')
    if (id) await page.selectOption('dialog select', id)
    await expect(page.locator('dialog input')).toHaveCount(1)
    await page.fill('dialog input', value)
    if (evidence && !id && value === name)
      await page.locator('dialog').screenshot({ path: evidence + '-name.png' })
    await button(page, '저장')
    await expect(page.locator('dialog')).toBeHidden()
  }
  const created = []
  let h, k
  try {
    h = await login(a, owner)
    if (createPeer) {
      await a.click('#settings')
      await button(a, '팀원 추가')
      const fields = a.locator('dialog input')
      await fields.nth(0).fill(peer[0])
      await fields.nth(1).fill('Test Member')
      await fields.nth(2).fill(peer[1])
      await button(a, '저장')
      await expect(a.locator('dialog')).toBeHidden()
    } else await edit(a, 'Test Member', peer[0])
    k = await login(b, peer)
    await expect(b.locator('#who')).toHaveText('Test Member')
    expect((await b.request.get('/api/profiles')).status()).toBe(401)
    if (createPeer)
      expect(
        (
          await b.request.post('/api/profile', {
            headers: k,
            data: { name: owner[0], displayName: 'denied' },
          })
        ).status(),
      ).toBe(403)
    for (const displayName of ['a'.repeat(51), 'a\nb', '\u202eb']) {
      expect(
        (
          await b.request.post('/api/profile', {
            headers: k,
            data: { displayName },
          })
        ).status(),
      ).toBe(400)
    }
    await edit(b, name)
    await b.selectOption('#side .language select', 'en')
    await expect(b.locator('html')).toHaveAttribute('lang', 'en')
    await expect(b.locator('#who')).toHaveText(name)
    await b.selectOption('#side .language select', 'ko')
    await expect(b.locator('html')).toHaveAttribute('lang', 'ko')
    await expect(b.locator('#who')).toHaveText(name)
    const create = async (kind, headers) => {
      const r = await a.request.post('/api/docs', {
        headers,
        data: {
          title,
          kind,
          ...(kind === 'md'
            ? {
                entry: 'index.md',
                files: [
                  {
                    path: 'index.md',
                    base64: Buffer.from('이름과 멘션').toString('base64'),
                  },
                ],
              }
            : {}),
        },
      })
      expect(r.ok()).toBeTruthy()
      const doc = await r.json()
      created.push([doc.id, headers, doc.owner])
      return doc
    }
    const doc = await create('md', k)
    expect(doc.owner).toBe(peer[0])
    expect(doc.ownerDisplayName).toBe(name)
    await a.reload()
    await a.fill('#finder input', name)
    await expect(
      a.locator('#list button.columns').filter({ hasText: title }),
    ).toContainText(name)
    await a.goto('/d/' + doc.id)
    await expect(a.locator('#meta')).toContainText(full)
    await a.click('.review-comments')
    const text = a.locator('.review-panel textarea')
    await text.fill('@서윤')
    await expect(a.locator('.mention-menu')).toContainText(full)
    if (evidence)
      await a
        .locator('.review-panel')
        .screenshot({ path: evidence + '-mention.png' })
    await text.press('Enter')
    await expect(text).toHaveValue('@' + peer[0] + ' ')
    await text.fill('@' + peer[0] + ' 확인 부탁드립니다.')
    await a.click('.review-panel [title=등록]')
    await expect(a.locator('.review-note mark')).toHaveText(full)
    await b.goto('/d/' + doc.id)
    await b.click('.review-history')
    await expect(b.locator('.review-version').first()).toContainText(full)
    await b.click('.review-comments')
    await b.click('.review-thread [title=답글]')
    await b.fill('.review-panel textarea', '확인했습니다.')
    await b.click('.review-panel [title=등록]')
    await expect(b.locator('.review-note').last()).toContainText(full)
    await a.click('.inbox-toggle')
    await expect(
      a.locator('dialog .inbox-item').filter({ hasText: title }).first(),
    ).toContainText(full)
    await a.click('#close')
    const board = await create('board', h)
    for (const page of [a, b]) await page.goto('/d/' + board.id)
    for (const page of [a, b])
      await expect(page.locator('.board-people')).toContainText(full, {
        timeout: 15000,
      })
    await edit(b, '김서윤')
    await expect(a.locator('.board-people')).toContainText('김서윤')
    await a.click('[title="보드 설정"]')
    await expect(a.locator('.board-members')).toContainText('김서윤')
    await a.click('#close')
    await edit(a, name, peer[0])
    await expect(b.locator('.board-people')).toContainText(full)
    await b.reload()
    await expect(b.locator('#who')).toHaveText(name)
    expect(errors).toEqual([])
    console.log(
      'PASS profiles, unchanged IDs, language switch, names, mentions, notifications, history and board presence',
    )
  } finally {
    for (const [id, headers, user] of created) {
      const url = '/api/docs/' + id
      const d = await (await a.request.get(url, { headers })).json()
      expect(d.owner === user && d.title === title).toBeTruthy()
      expect(
        (
          await a.request.delete(url, {
            headers,
            data: { revision: d.revision },
          })
        ).ok(),
      ).toBeTruthy()
    }
    for (const [p, headers] of [
      [a, h],
      [b, k],
    ]) {
      if (headers) await p.request.post('/api/logout', { headers, data: {} })
      await p.close()
    }
  }
}
