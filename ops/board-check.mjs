// Shared local and deployment checks. Each page has a different storage area,
// network connection and real Wikigent login. Only remove documents created here.
import { expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'

export async function checkBoards(
  browser,
  { baseURL, owner, peer, createPeer = false, evidence, fallback = false },
) {
  const a = await browser.newPage({
    baseURL,
    viewport: { width: 1370, height: 860 },
  })
  const b = await browser.newPage({
    baseURL,
    viewport: { width: 1370, height: 860 },
  })
  const pages = [a, b]
  if (fallback)
    for (const p of pages)
      await p.routeWebSocket('**/collab/**', (route) =>
        route.close({ code: 1006 }),
      )
  if (fallback) {
    // Reproduce the case where an ACK arrives after the end of a gesture.
    // The last drag coordinates must be sent even if the first save is slow.
    for (const p of pages)
      await p.addInitScript(() => {
        const request = window.fetch
        window.fetch = async (url, options) => {
          const response = await request(url, options)
          if (
            String(url).startsWith('/api/collab/') &&
            JSON.parse(options.body).action === 'poll' &&
            response.ok &&
            (await response.clone().json()).messages.some(
              (m) => m.type === 'saved',
            )
          )
            await new Promise((resolve) => setTimeout(resolve, 220))
          return response
        }
      })
  }
  const title = 'Board QA ' + randomUUID().slice(0, 8)
  const errors = [],
    created = []
  const wait = (fn) => expect.poll(fn, { timeout: 13500 })
  const auth = async (p, [name, password]) => {
    p.setDefaultTimeout(14000)
    p.on('pageerror', (e) => errors.push(e.message.slice(0, 130)))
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
  const stage = (p) =>
    p.frameLocator('.board-frame').locator('canvas.interactive')
  const connected = async (p) => {
    await stage(p).waitFor()
    await p.waitForSelector('[data-state=saved]')
  }
  const draw = async (p, tool, x, y, w = 132, h = 96) => {
    const frame = p.frameLocator('.board-frame')
    await frame
      .locator('label[title*="— ' + tool + ' "]')
      .first()
      .click()
    const canvas = await stage(p).boundingBox()
    await p.mouse.move(canvas.x + x, canvas.y + y)
    await p.mouse.down()
    // Let Excalidraw handle the drag on successive animation frames.
    // WebKit can otherwise deliver pointerup before the last move is painted.
    for (let i = 1; i <= 5; i++) {
      await p.mouse.move(
        canvas.x + x + (w * i) / 5,
        canvas.y + y + (h * i) / 5,
        { steps: 1 },
      )
      await frame
        .locator('canvas.interactive')
        .evaluate(
          () =>
            new Promise((done) =>
              requestAnimationFrame(() => requestAnimationFrame(() => done())),
            ),
        )
    }
    await p.mouse.up()
    await p.keyboard.press('Escape')
  }
  // Count dark drawing pixels in each region of the rendered static layer,
  // independently of WebSocket events, selection outlines and remote pointers.
  const ink = (p, x = 0, y = 0, w = 1000, h = 680) =>
    p
      .frameLocator('.board-frame')
      .locator('canvas.static')
      .evaluate(
        (el, [x, y, w, h]) => {
          const d = el.getContext('2d').getImageData(x, y, w, h).data
          let pixels = 0
          for (let k = 0; k < d.length; k += 4)
            if (
              d[k + 3] > 100 &&
              d[k] < 140 &&
              d[k + 1] < 140 &&
              d[k + 2] < 140
            )
              pixels++
          return pixels
        },
        [x, y, w, h],
      )
  let headers, other
  try {
    headers = await auth(a, owner)
    if (createPeer) {
      const r = await a.request.post('/api/users', {
        headers,
        data: { name: peer[0], password: peer[1] },
      })
      expect(r.status()).toBe(200)
    }
    other = await auth(b, peer)
    await a.click('#library .create')
    await a.fill('#new-title', title)
    await a.selectOption('#new-kind', 'board')
    await a.click('#create-page')
    await a.waitForURL('**/d/*')
    const url = a.url(),
      id = url.split('/').pop()
    created.push(id)
    const meta = async () =>
      await (await a.request.get('/api/docs/' + id, { headers })).json()
    const read = async () => {
      const d = await meta()
      return (
        await (await a.request.get(d.base + d.entry + '?raw')).json()
      ).elements.filter((e) => !e.isDeleted)
    }
    await b.goto(url)
    await Promise.all(pages.map(connected))
    for (const page of pages) {
      await expect(page.locator('.board-people')).toContainText(owner[0])
      await expect(page.locator('.board-people')).toContainText(peer[0])
    }
    const transport = await b
      .frameLocator('.board-frame')
      .locator('body')
      .getAttribute('data-transport')
    if (createPeer) expect(transport).toBe(fallback ? 'http' : 'ws')
    console.log('Transport', transport)
    console.log('Two account IDs and independent live sessions passed')
    await Promise.all([draw(a, 'R', 290, 170), draw(b, 'O', 730, 180)])
    await wait(async () => (await read()).map((e) => e.type).sort()).toEqual([
      'ellipse',
      'rectangle',
    ])
    await wait(() => ink(b, 275, 155, 170, 130)).toBeGreaterThan(100)
    await wait(() => ink(a, 715, 165, 170, 130)).toBeGreaterThan(100)
    await Promise.all(pages.map(connected))
    console.log(
      'Simultaneous edits, both remote canvases and durable autosave passed',
    )
    if (evidence)
      for (const [i, p] of pages.entries())
        await p
          .locator('#document')
          .screenshot({ path: evidence + '-' + i + '.png' })
    // WebKit can still establish a new WebSocket during network emulation.
    // Also reject any new socket attempts until the network is restored.
    let isolated = true
    if (!fallback && browser.browserType().name() === 'webkit')
      await b.routeWebSocket('**/collab/**', (route) => {
        if (isolated) return route.close({ code: 1006 })
        route.connectToServer()
      })
    await b.context().setOffline(true)
    await b.waitForSelector('[data-state=offline]')
    await draw(a, 'D', 300, 415)
    await wait(async () => (await read()).length).toBe(3)
    await draw(b, 'R', 720, 415)
    await expect(b.locator('[data-state=offline]')).toBeVisible()
    await wait(async () => (await read()).length).toBe(3)
    isolated = false
    await b.context().setOffline(false)
    await connected(b)
    await wait(async () => (await read()).length).toBe(4)
    await wait(async () =>
      (await read()).map((e) => [Math.round(e.width), Math.round(e.height)]),
    ).toEqual(Array(4).fill([132, 96]))
    await wait(() => ink(b, 285, 400, 170, 130)).toBeGreaterThan(90)
    await wait(() => ink(a, 705, 400, 170, 130)).toBeGreaterThan(100)
    console.log('Offline edits in both sessions and reconnect merge passed')
    await Promise.all(pages.map((p) => p.reload()))
    await Promise.all(pages.map(connected))
    for (const p of pages) await wait(() => ink(p)).toBeGreaterThan(550)
    expect((await read()).length).toBe(4)
    expect(
      (
        await b.request.post('/api/boards/' + id + '/settings', {
          headers: other,
          data: { title, editors: null },
        })
      ).status(),
    ).toBe(403)
    await a.click('[title="보드 설정"]')
    await a.selectOption('dialog select', 'selected')
    await a.click('dialog [title=저장]')
    await b.waitForSelector('[data-state=readonly]')
    await expect(
      b.frameLocator('.board-frame').locator('label[title*="— R "]'),
    ).not.toBeVisible()
    const https = async (body, auth = other) =>
      b.request.post('/api/collab/' + id, { headers: auth, data: body })
    const open = await (await https({ action: 'open', name: owner[0] })).json()
    const client = open.client
    expect(open.messages[0].name).toBe(peer[0])
    expect(open.messages[0].write).toBe(false)
    expect((await https({ action: 'poll', client }, headers)).status()).toBe(
      410,
    )
    await https({
      action: 'send',
      client,
      message: {
        type: 'patch',
        seq: 1,
        name: owner[0],
        background: '#cccccc',
        elements: [],
        files: [],
      },
    })
    const deniedPost = await (await https({ action: 'poll', client })).json()
    expect(deniedPost.messages.some((m) => m.type === 'readonly')).toBe(true)
    await https({ action: 'close', client })
    if (transport === 'ws') {
      const denied = await b.evaluate(
        ({ id, ownerName }) =>
          new Promise((resolve, reject) => {
            const endpoint = new URL('/collab/' + id, location.href)
            endpoint.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
            const socket = new WebSocket(endpoint)
            socket.onopen = () =>
              socket.send(
                JSON.stringify({
                  token: localStorage.wikigent,
                  name: ownerName,
                }),
              )
            socket.onerror = () => reject(new Error('Session connection error'))
            socket.onmessage = (e) => {
              const msg = JSON.parse(e.data)
              if (msg.type === 'init') {
                if (msg.write || msg.name === ownerName) {
                  socket.close()
                  resolve(false)
                  return
                }
                socket.send(
                  JSON.stringify({
                    type: 'patch',
                    name: ownerName,
                    seq: 1,
                    background: '#cccccc',
                    elements: [],
                    files: [],
                  }),
                )
              }
              if (msg.type === 'readonly' || msg.type === 'saved') {
                socket.close()
                resolve(msg.type === 'readonly')
              }
            }
          }),
        { id, ownerName: owner[0] },
      )
      expect(denied).toBe(true)
    }
    await a.click('[title="보드 설정"]')
    await a
      .locator('dialog input[type=checkbox]')
      .filter({ visible: true })
      .and(a.locator('[value="' + peer[0] + '"]'))
      .check()
    await a.click('dialog [title=저장]')
    await connected(b)
    await draw(b, 'D', 500, 335)
    await wait(async () => (await read()).length).toBe(5)
    console.log(
      'Reload, owner-only settings, live downgrade and ID-based restore passed',
    )
    await a.click('#side .create')
    await a.fill('#new-title', title + ' MD')
    await a.click('#create-page')
    await a.click('#tools [title=화이트보드]')
    await a.click('dialog [title="' + title + '"]')
    await expect(a.locator('.board-embed')).toContainText(title)
    await wait(() => ink(a)).toBeGreaterThan(100)
    await a.click('#actions [title="저장"]')
    await a.waitForSelector('#actions [title="편집"]')
    const md = a.url().split('/').pop()
    expect(md).not.toBe(id)
    created.push(md)
    // Verify the newly saved view before reloading. The edit button can
    // appear while WebKit is still importing the preview frame's module.
    await expect(a.locator('.board-embed')).toContainText(title)
    await wait(() => ink(a)).toBeGreaterThan(100)
    await a.reload()
    await expect(a.locator('.board-embed')).toContainText(title)
    await wait(() => ink(a)).toBeGreaterThan(100)
    const before = await ink(a)
    await draw(b, 'R', 800, 520, 105, 105)
    await wait(async () => (await read()).length).toBe(6)
    // A shape is visible while still being resized. Wait for the final
    // coordinates and the save acknowledgement before deleting this fixture.
    await wait(async () =>
      (await read()).some(
        (e) => Math.round(e.width) === 105 && Math.round(e.height) === 105,
      ),
    ).toBe(true)
    await connected(b)
    await wait(() => ink(a)).not.toBe(before)
    const data = await (
      await a.request.get('/api/docs/' + md, { headers })
    ).json()
    const source = await (
      await a.request.get(data.base + data.entry + '?raw')
    ).text()
    expect(source).toContain('whiteboard\n' + id)
    if (evidence)
      await a.locator('#document').screenshot({ path: evidence + '-embed.png' })
    console.log(
      'Saved Markdown embed, live update and original board ID passed',
    )
    expect(errors).toEqual([])
  } finally {
    for (const id of created.reverse()) {
      const d = await (
        await a.request.get('/api/docs/' + id, { headers })
      ).json()
      if (d.owner === owner[0] && [title, title + ' MD'].includes(d.title))
        expect(
          (
            await a.request.delete('/api/docs/' + id, {
              headers,
              data: { revision: d.revision },
            })
          ).ok(),
        ).toBe(true)
    }
    for (const [page, authHeaders] of [
      [a, headers],
      [b, other],
    ]) {
      if (authHeaders)
        await page.request.post('/api/logout', {
          headers: authHeaders,
          data: {},
        })
    }
    await Promise.all(pages.map((p) => p.close()))
  }
}
