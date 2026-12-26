import { test, expect } from '@playwright/test'
import { checkBoards } from '../ops/board-check.mjs'
test('Excalidraw real two-account collaboration, reconnect and live Markdown', async ({
  browser,
  baseURL,
  browserName,
}) => {
  test.setTimeout(90000)
  await checkBoards(browser, {
    baseURL,
    owner: ['admin', 'test-only-12345'],
    peer: [
      'peer_' + browserName + '_' + test.info().repeatEachIndex,
      'other-test-12345',
    ],
    createPeer: true,
  })
})
test('the two sessions also collaborate through a reverse proxy without Upgrade', async ({
  browser,
  baseURL,
  browserName,
}) => {
  test.setTimeout(90000)
  await checkBoards(browser, {
    baseURL,
    owner: ['admin', 'test-only-12345'],
    peer: [
      'proxy_' + browserName + '_' + test.info().repeatEachIndex,
      'other-test-12345',
    ],
    createPeer: true,
    fallback: true,
  })
})
test('inline calendar, time and status remember the selected values in both languages', async ({
  page: p,
}) => {
  await p.goto('/')
  await p.fill('[name=name]', 'admin')
  await p.fill('[name=password]', 'test-only-12345')
  await p.click('#signin button')
  await p.click('#library .create')
  await p.click('#create-page')
  await p.locator('.wikigent-md').fill('리뷰 회의 ')
  await p.click('#tools [title="날짜 및 시간"]')
  await p.click('dialog [title="지금"]')
  await expect(p.locator('dialog [type=time]')).toHaveValue(/^\d\d:\d\d$/)
  await p.fill('dialog [type=date]', '2028-02-01')
  await p.click('dialog [title="2028-02-29"]')
  await p.fill('dialog [type=time]', '16:40')
  await p.click('dialog [title="삽입"]')
  await expect(p.locator('time.date')).toHaveText(/2028.*29.*16:40/)
  await p.click('#tools [title=상태]')
  await p.click('dialog [title="검토 중"]')
  await expect(p.locator('.wikigent-md .review')).toHaveText('검토 중')
  await p.click('time.date')
  await p.fill('dialog [type=time]', '17:15')
  await p.click('dialog [title="적용"]')
  await p.click('.wikigent-md .review')
  await p.click('dialog [title="완료"]')
  await p.click('#actions [title=원문]')
  await expect(p.locator('#source')).toHaveValue(
    /리뷰 회의.*wikigent-date-2028-02-29T17:15.*wikigent-status-done/,
  )
  await p.click('#actions [title="화면 편집"]')
  await p.click('#actions [title=저장]')
  await p.waitForSelector('#actions [title=편집]')
  await p.reload()
  await expect(p.locator('time.date')).toHaveAttribute(
    'datetime',
    '2028-02-29T17:15',
  )
  if (!(await p.locator('#side').isVisible())) await p.click('#menu')
  await p.selectOption('#side select', 'en')
  await expect(p.locator('.wikigent-md .done')).toHaveText('Done')
  await expect(p.locator('time.date')).toContainText('17:15')
  await p.click('#actions [title=Edit]')
  await p.click('time.date')
  await p.click('dialog [title=Today]')
  await p.uncheck('dialog [type=checkbox]')
  await p.click('dialog [title=Apply]')
  await expect(p.locator('time.date')).toHaveAttribute(
    'datetime',
    /^\d{4}-\d\d-\d\d$/,
  )
})
test('a public Markdown link cannot grant access to an embedded board', async ({
  page: p,
  browser,
  request,
}) => {
  const auth = await request.post('/api/login', {
    data: { name: 'admin', password: 'test-only-12345' },
  })
  const headers = { Authorization: 'Bearer ' + (await auth.json()).token }
  const board = await (
    await request.post('/api/docs', {
      headers,
      data: { kind: 'board', title: 'Team private' },
    })
  ).json()
  const path = '/api/docs/' + board.id
  expect(
    (
      await request.post(path + '/share', {
        headers,
        data: { revision: 1, enabled: true },
      })
    ).status(),
  ).toBe(403)
  expect((await request.get(path)).status()).toBe(401)
  const md = await (
    await request.post('/api/docs', {
      headers,
      data: {
        kind: 'md',
        title: 'Public demo',
        entry: 'note.md',
        files: [
          {
            path: 'note.md',
            base64: Buffer.from(
              '~~~whiteboard\n' + board.id + '\n~~~',
            ).toString('base64'),
          },
        ],
      },
    })
  ).json()
  const share = await (
    await request.post('/api/docs/' + md.id + '/share', {
      headers,
      data: { revision: 1, enabled: true },
    })
  ).json()
  await p.goto('/s/' + share.share)
  await expect(p.locator('.board-embed')).toHaveText('팀 전용 화이트보드')
  await expect(p.locator('.board-frame')).toHaveCount(0)
  const code = await p.evaluate(
    (id) =>
      new Promise((resolve) => {
        const ws = new WebSocket('ws://' + location.host + '/collab/' + id)
        ws.onopen = () =>
          ws.send(JSON.stringify({ token: 'unregistered', name: 'admin' }))
        ws.onclose = (e) => resolve(e.code)
      }),
    board.id,
  )
  expect(code).toBe(4401)
})
