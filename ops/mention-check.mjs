import { expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'

export async function checkMentions(
  browser,
  { baseURL, owner, peer, createPeer = false, evidence },
) {
  const a = await browser.newPage({
    baseURL,
    viewport: { width: 1340, height: 845 },
  })
  const b = await browser.newPage({
    baseURL,
    viewport: { width: 1340, height: 845 },
  })
  const title = '검토 회의 · ' + randomUUID().slice(0, 8)
  const source =
    '# 출시 준비\n\n지난 출시일을 참고했습니다.\n\n이번 **출시일** 확인 부탁드립니다.\n\n<!-- author note -->\n\n~~~html\n<!-- [CC] sample [/CC] -->\n~~~\n'
  const errors = []
  let id, h, k
  const auth = async (page, account) => {
    page.setDefaultTimeout(11500)
    page.on('pageerror', (e) => errors.push(e.name))
    page.on('response', (r) => {
      if (r.status() >= 500 && new URL(r.url()).pathname.startsWith('/api/'))
        errors.push('API ' + r.status())
    })
    await page.goto('/')
    await page.fill('[name=name]', account[0])
    await page.fill('[name=password]', account[1])
    await page.click('#signin button')
    await page.waitForSelector('#library')
    return {
      Authorization:
        'Bearer ' + (await page.evaluate(() => localStorage.wikigent)),
    }
  }
  const note = (p) => p.locator('.review-panel textarea')
  const panel = (p) => p.locator('.review-panel')
  const send = async (p, msg) => {
    if (msg) await note(p).fill(msg)
    await panel(p).locator('[title="등록"]').click()
    await expect(note(p)).toHaveValue('')
  }
  const notifications = async (headers) => {
    const r = await a.request.get('/api/notifications', { headers })
    expect(r.status()).toBe(200)
    return (await r.json()).rows.filter((n) => n.doc === id)
  }
  const openNotice = async (p, fragment) => {
    await p.click('.inbox-toggle')
    const entry = p
      .locator('dialog .inbox-item.unread')
      .filter({ hasText: title })
      .filter({ hasText: fragment })
    await expect(entry).toHaveCount(1, { timeout: 8000 })
    if (evidence && p === b && fragment.includes('금요일'))
      await p.locator('dialog').screenshot({ path: evidence + '-inbox.png' })
    await entry.click()
    await expect(p.locator('.current-note')).toContainText(fragment)
  }
  try {
    h = await auth(a, owner)
    if (createPeer)
      expect(
        (
          await a.request.post('/api/users', {
            headers: h,
            data: { name: peer[0], password: peer[1] },
          })
        ).ok(),
      ).toBeTruthy()
    k = await auth(b, peer)
    const file = (s) => ({
      path: 'memo.md',
      base64: Buffer.from(s).toString('base64'),
    })
    const result = await a.request.post('/api/docs', {
      headers: h,
      data: { title, entry: 'memo.md', kind: 'md', files: [file(source)] },
    })
    expect(result.status()).toBe(200)
    id = (await result.json()).id
    const path = '/api/docs/' + id,
      review = '/api/review/' + id + '/'
    const raw = async () =>
      (await (await a.request.get(review + 'source', { headers: h })).json())
        .source
    const comments = async () =>
      await (await a.request.get(review + 'comments', { headers: h })).json()
    await b.goto('/d/' + id)
    await b
      .locator('.wikigent-md strong')
      .first()
      .evaluate((node) => {
        const selection = getSelection()
        selection.removeAllRanges()
        const r = document.createRange()
        r.selectNodeContents(node)
        selection.addRange(r)
      })
    await b.click('.quote-action')
    await send(b, '금요일로 확정할까요?')
    await expect
      .poll(async () => (await notifications(h)).map((r) => r.reason))
      .toEqual(['comment'])
    expect(await notifications(k)).toEqual([])
    await expect(a.locator('.inbox-count')).not.toHaveText('', {
      timeout: 9000,
    })
    await openNotice(a, '금요일로 확정')
    await expect.poll(async () => (await notifications(h))[0].seen).toBe(1)
    await a.locator('.review-thread [title="답글"]').first().click()
    await send(a, '네, 금요일 오후입니다.')
    await expect
      .poll(async () => (await notifications(k)).map((r) => r.reason))
      .toEqual(['reply'])
    await openNotice(b, '금요일 오후')
    await panel(b).locator('.current-note [title="답글"]').click()
    await note(b).fill('@' + owner[0].slice(0, 2))
    await expect(b.locator('.mention-menu')).toBeVisible()
    if (evidence) await panel(b).screenshot({ path: evidence + '-menu.png' })
    await b
      .locator('.mention-menu [role=option]')
      .filter({ hasText: '@' + owner[0] })
      .first()
      .click()
    await expect(note(b)).toHaveValue('@' + owner[0] + ' ')
    await note(b).pressSequentially('14:00')
    await note(b).fill('@' + owner[0] + ' 14시에 반영하겠습니다. -->')
    await send(b)
    await expect
      .poll(async () => (await notifications(h)).map((r) => r.reason))
      .toEqual(['mention', 'comment'])
    await openNotice(a, '14시에 반영')
    await expect(a.locator('.current-note mark')).toHaveText('@' + owner[0])
    const rows = await comments()
    expect(rows.map((i) => i.parent)).toEqual([null, rows[0].id, rows[1].id])
    expect((await notifications(k)).length).toBe(1)
    if (evidence)
      await a.locator('#desk').screenshot({ path: evidence + '-nested.png' })
    console.log(
      'Two account IDs: owner notification, reply, autocomplete, nested mention deduplication, read status and jump passed',
    )
    const annotated = await raw()
    expect(annotated).toContain('이번 **출시일**<!-- [CC] ')
    const cc = annotated.match(
      /<!-- \[CC\] (\{"wikigent":1,.*?\}) \[\/CC\] -->/,
    )
    const tree = JSON.parse(cc[1])
    expect(tree.replies[0].replies[0].mentions).toEqual([owner[0]])
    expect(tree.replies[0].replies[0].message.endsWith('-->')).toBeTruthy()
    expect(annotated.replace(cc[0], '')).toBe(source)
    await a.click('[title="주석 포함 원문"]')
    await expect(a.locator('.cc-source')).toHaveText(annotated, {
      useInnerText: false,
    })
    await a.click('#close')
    await panel(a).locator('[title="닫기"]').click()
    await a.click('#actions [title="파일 및 내보내기"]')
    for (const select of ['다운로드', '전체 ZIP 내보내기']) {
      const dl = a.waitForEvent('download')
      await a.click('dialog [title="' + select + '"]')
      const bytes = await readFile(await (await dl).path())
      const exported =
        select === '다운로드' ? bytes : Buffer.from(unzipSync(bytes)['memo.md'])
      expect(exported.toString()).toBe(source)
    }
    await a.click('#close')
    console.log(
      'Inline CC placement, nested Markdown tree and exact bytes of direct and ZIP exports passed',
    )
    const status = await a.request.put(path, {
      headers: h,
      data: {
        revision: 1,
        files: [file('추가한 문단입니다.\n\n' + annotated)],
      },
    })
    expect(status.status()).toBe(200)
    expect(await raw()).toBe('추가한 문단입니다.\n\n' + annotated)
    expect((await comments()).length).toBe(3)
    const docs = await status.json()
    expect(
      await (await a.request.get(docs.base + docs.entry + '?raw')).text(),
    ).toBe('추가한 문단입니다.\n\n' + source)
    await a.reload()
    await a.click('.review-comments')
    await send(a, '초안 확인 · 파일 첨부 예정')
    const last = (await comments()).at(-1)
    await expect.poll(async () => (await notifications(k)).length).toBe(1)
    const ad = await a.request.post(review + 'comments', {
      headers: h,
      data: {
        action: 'edit',
        id: last.id,
        message:
          'user@' +
          peer[0] +
          ' @' +
          owner[0] +
          ' @no_such_qa_000000000000000000000000',
      },
    })
    expect(ad.status()).toBe(200)
    expect((await notifications(k)).length).toBe(1)
    expect((await notifications(h)).length).toBe(2)
    await a.reload()
    await a.click('.review-comments')
    await panel(a)
      .locator('article')
      .last()
      .locator('[title="댓글 수정"]')
      .click()
    await send(a, '@' + peer[0] + ' 단독 멘션 확인 @' + peer[0])
    await expect
      .poll(async () => (await notifications(k)).map((n) => n.reason))
      .toEqual(['mention', 'reply'])
    const newNote = (await notifications(k))[0]
    await a.request.post('/api/notifications', {
      headers: h,
      data: { id: newNote.id },
    })
    expect((await notifications(k))[0].seen).toBe(0)
    await b.setViewportSize({ width: 375, height: 790 })
    await b.reload()
    await openNotice(b, '단독 멘션 확인')
    await expect
      .poll(async () => (await notifications(k)).every((n) => n.seen))
      .toBe(true)
    expect(
      await b.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(375)
    if (evidence)
      await b
        .locator('.review-panel')
        .screenshot({ path: evidence + '-mobile.png' })
    console.log(
      'Independent mention on edit, no self or email notification, recipient isolation and mobile jump passed',
    )
    if (createPeer) {
      const published = await (
        await a.request.post(path + '/share', {
          headers: h,
          data: { enabled: true, revision: 2 },
        })
      ).json()
      const pub = await (
        await a.request.get('/api/public/' + published.share)
      ).json()
      expect(
        await (await a.request.get(pub.base + pub.entry + '?raw')).text(),
      ).toBe('추가한 문단입니다.\n\n' + source)
      expect((await a.request.get(review + 'source')).status()).toBe(401)
      expect((await a.request.get('/api/notifications')).status()).toBe(401)
      await a.request.post(review + 'comments', {
        headers: h,
        data: { action: 'resolve', id: rows[0].id, done: true },
      })
      expect(
        (
          await b.request.post(review + 'comments', {
            headers: k,
            data: { action: 'reply', id: rows[2].id, message: 'closed' },
          })
        ).status(),
      ).toBe(409)
      await a.request.post(review + 'comments', {
        headers: h,
        data: { action: 'delete', id: rows[1].id },
      })
      expect((await comments())[2].parent).toBe(rows[1].id)
      expect((await notifications(k)).map((n) => n.reason)).toEqual(['mention'])
      await a.request.post(review + 'comments', {
        headers: h,
        data: {
          action: 'add',
          revision: 3,
          message: '@' + peer[0] + ' 읽음 테스트',
        },
      })
      await b.click('.inbox-toggle')
      await b.click('[title="모두 읽음"]')
      await expect
        .poll(async () => (await notifications(k)).every((n) => n.seen))
        .toBe(true)
    }
    console.log(
      'Position after page update, private output separation and no duplicate import passed',
    )
    expect(errors).toEqual([])
  } finally {
    if (id && h) {
      const path = '/api/docs/' + id,
        d = await (await a.request.get(path, { headers: h })).json()
      if (d.owner === owner[0] && d.title === title)
        expect(
          (
            await a.request.delete(path, {
              headers: h,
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
