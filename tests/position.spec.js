import { test, expect } from '@playwright/test'

async function setup(p) {
  p.on('pageerror', (e) => {
    throw e
  })
  await p.route('https://www.youtube-nocookie.com/**', (r) =>
    r.fulfill({ body: 'player', contentType: 'text/html' }),
  )
  await p.goto('/')
  await p.fill('[name=name]', 'admin')
  await p.fill('[name=password]', 'test-only-12345')
  await p.click('#signin button')
  await p.click('#library .create')
  await p.fill('#new-title', 'Position QA')
  await p.click('#create-page')
  await p.click('#actions .mode')
  await p.fill(
    '#source',
    'Intro line\n\n| H1 | H2 |\n| --- | --- |\n| Left | Right |\n\n- List\n  - [ ] Task\n\nEnd line',
  )
  await p.click('#actions .mode')
  return p.locator('.wikigent-md')
}

test('typed encrypt stays at the caret in a cell, a list, a nested task and a sentence', async ({
  page: p,
}) => {
  test.setTimeout(65000)
  const ed = await setup(p)
  const matches = ['td:nth-child(2) p', 'li > p', 'li li p', 'p']
  for (const [i, selector] of matches.entries()) {
    const target = ed.locator(selector).first()
    await target.click()
    await p.keyboard.press('End')
    if (i === 3) for (let j = 0; j < 4; j++) await p.keyboard.press('ArrowLeft')
    await p.keyboard.type((i === 1 ? '' : ' ') + '/encrypt')
    await p.keyboard.press('Enter')
    await expect(p.locator('.secret-dialog')).toBeVisible({ timeout: 2000 })
    await p.fill('.secret-dialog textarea', '**Uno ' + i + '**')
    await p.fill('.secret-dialog input', 'test-only-secret')
    await p.press('.secret-dialog input', 'Enter')
    await expect(target.locator('.secret-open')).toHaveCount(1)
  }
  await p.click('#actions .mode')
  await p.waitForSelector('#source')
  const raw = await p.inputValue('#source')
  expect(raw).not.toMatch(/Uno|\/encrypt/)
  expect(raw.match(/wikigent-encrypted/g)).toHaveLength(4)
  await p.click('#actions .primary')
  await p.waitForSelector('#actions [title=편집]')
  await p.reload()
  for (const selector of matches)
    await expect(
      ed.locator(selector).first().locator('.secret-open'),
    ).toHaveCount(1)
  await ed.locator('td .secret-open').click()
  await p.fill('.secret-dialog input', 'test-only-secret')
  await p.press('.secret-dialog input', 'Enter')
  await expect(p.locator('.secret-preview strong')).toHaveText('Uno 0')
})

test('dropping files and a YouTube tab targets the hovered cell, then moving media keeps one file', async ({
  page: p,
}) => {
  test.setTimeout(50000)
  const ed = await setup(p)
  const target = ed.locator('td').last()
  const task = ed.locator('li li p')
  await ed.locator('p').first().click()
  await target.drop({
    files: {
      name: 'badge.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="65" height="50"><circle cx="20" cy="20" r="15"/></svg>',
      ),
    },
  })
  const img = target.locator('img[src]')
  await expect(img).toBeVisible()
  await img.dragTo(task)
  await expect(task.locator('img[src]')).toHaveCount(1)
  await expect(target.locator('img[src]')).toHaveCount(0)
  await ed
    .locator('td')
    .first()
    .drop({
      files: {
        name: 'movie.mp4',
        mimeType: 'video/mp4',
        buffer: Buffer.from('mockvideo'),
      },
    })
  const video = ed.locator('td video')
  await expect(video).toBeVisible()
  await video.hover()
  await ed.locator('td .move-media').dragTo(target)
  await expect(target.locator('video')).toHaveCount(1)
  const link = ed.locator('li > p').first()
  await link.evaluate((el) => {
    const d = new DataTransfer()
    d.setData('text/uri-list', '# YouTube\r\nhttps://youtu.be/M7lc1UVf-VE?t=20')
    d.setData('text/plain', 'Video title')
    const r = el.getBoundingClientRect()
    for (const type of ['dragover', 'drop'])
      el.dispatchEvent(
        new DragEvent(type, {
          clientX: r.left + 3,
          clientY: r.top + 10,
          bubbles: true,
          cancelable: true,
          dataTransfer: d,
        }),
      )
  })
  await expect(link.locator('.web-player iframe')).toHaveCount(1)
  await p.click('#actions .primary')
  await p.waitForSelector('#actions [title=편집]')
  await p.reload()
  await expect(ed.locator('img[src]')).toHaveCount(1)
  await expect(task.locator('img[src]')).toHaveCount(1)
  await expect(ed.locator('video')).toHaveCount(1)
  await expect(target.locator('video')).toHaveCount(1)
  await expect(link.locator('.web-player iframe')).toHaveCount(1)
})

test('immediate English Enter and mobile paragraph input preserve adjacent cell text', async ({
  page: p,
}) => {
  const ed = await setup(p)
  await ed.locator('p').last().click()
  await p.keyboard.press('End')
  await p.keyboard.press('Enter')
  await p.keyboard.type('/encrypt')
  await p.keyboard.press('Enter')
  await expect(p.locator('.secret-dialog')).toBeVisible()
  await p.keyboard.press('Escape')
  const cell = ed.locator('td p').first()
  await cell.click()
  await p.keyboard.press('End')
  for (let i = 0; i < 4; i++) await p.keyboard.press('ArrowLeft')
  await p.keyboard.insertText('/encrypt')
  await ed.evaluate((el) =>
    el.dispatchEvent(
      new InputEvent('beforeinput', {
        inputType: 'insertParagraph',
        cancelable: true,
        bubbles: true,
      }),
    ),
  )
  await p.fill('.secret-dialog textarea', 'secret')
  await p.fill('.secret-dialog input', 'temp-credential')
  await p.press('.secret-dialog input', 'Enter')
  await expect(cell.locator('.secret-open')).toBeVisible()
  await expect(cell).toContainText('Left')
  await p.click('#actions .mode')
  await expect(p.locator('#source')).toHaveValue(/wikigent-encrypted-.*\)Left/)
})

test('a browser hyperlink dragged into the editor becomes a player with its timestamp', async ({
  page: p,
}) => {
  const ed = await setup(p)
  await p.evaluate(() => {
    const a = document.createElement('a')
    a.id = 'drag-link-source'
    a.innerText = 'YouTube'
    a.style.cssText =
      'position: fixed; right: 10px; top: 50%; z-index: 80; background: white;'
    a.href = 'https://www.youtube.com/watch?v=M7lc1UVf-VE&t=77'
    a.draggable = true
    document.body.append(a)
  })
  const cell = ed.locator('td').first()
  const start = await p.locator('#drag-link-source').boundingBox()
  const end = await cell.boundingBox()
  await p.mouse.move(start.x + 10, start.y + 8)
  await p.mouse.down()
  await p.mouse.move(end.x + 6, end.y + 6, { steps: 16 })
  await p.mouse.move(end.x + 30, end.y + 13, { steps: 4 })
  await p.mouse.up()
  await expect(cell.locator('.web-player iframe')).toHaveCount(1)
  await expect(cell.locator('iframe')).toHaveAttribute('src', /start=77/)
})

test('move an existing YouTube link into a cell without duplicating its caption', async ({
  page: p,
}) => {
  const ed = await setup(p)
  await p.click('#actions .mode')
  await p.fill(
    '#source',
    '[Sample clip](https://youtu.be/M7lc1UVf-VE)\n\n| Header |\n| --- |\n| Body |',
  )
  await p.click('#actions .mode')
  await ed.locator('a').dragTo(ed.locator('td'), { steps: 12 })
  await expect(ed.locator('td .web-player iframe')).toHaveCount(1)
  await expect(ed).not.toContainText('Sample clip')
})

test('the slash menu works in an empty cell and selection encryption preserves the text on both sides', async ({
  page: p,
}) => {
  const ed = await setup(p)
  await p.click('#actions .mode')
  await p.fill('#source', '| First | Second |\n| --- | --- |\n| | abcTESTxyz |')
  await p.click('#actions .mode')
  const cells = ed.locator('td p')
  await cells.first().click()
  await p.keyboard.type('/encrypt')
  const option = p.locator('.list-commands [data-command=encrypt]')
  await expect(option).toBeVisible()
  await option.click()
  await p.fill('.secret-dialog textarea', 'Hidden note')
  await p.fill('.secret-dialog input', 'only-for-testing')
  await p.press('.secret-dialog input', 'Enter')
  await expect(cells.first().locator('.secret-open')).toBeVisible()
  await cells.last().click()
  // End moves to a visual line boundary when the cell wraps on mobile.
  await cells.last().evaluate((el) => {
    const text = el.firstChild
    const start = text.textContent.indexOf('TEST')
    getSelection().setBaseAndExtent(text, start, text, start + 4)
  })
  await expect
    .poll(() => p.evaluate(() => getSelection().toString()))
    .toBe('TEST')
  const encrypt = p.locator('#tools [title="암호화"]')
  await encrypt.scrollIntoViewIfNeeded()
  await encrypt.click()
  await expect(p.locator('.secret-dialog textarea')).toHaveValue('TEST')
  await p.fill('.secret-dialog input', 'only-for-testing')
  await p.press('.secret-dialog input', 'Enter')
  await expect(cells.last().locator('.secret-open')).toBeVisible()
  await p.click('#actions .mode')
  await expect(p.locator('#source')).toHaveValue(
    /abc!\[Encrypted\]\(#wikigent-encrypted-[^)]+\)xyz/,
  )
  expect(await p.inputValue('#source')).not.toMatch(/Hidden note|TESTxyz/)
})

test.describe('mobile drag handle', () => {
  test.use({
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    isMobile: true,
  })
  async function dragGrip(p, grip, task) {
    const start = await grip.boundingBox()
    const dest = await task.boundingBox()
    const session = await p.context().newCDPSession(p)
    for (let i = 0; i <= 8; i++) {
      const x =
        (start.x + start.width / 2) * (1 - i / 8) + ((dest.x + 10) * i) / 8
      const y =
        (start.y + start.height / 2) * (1 - i / 8) + ((dest.y + 10) * i) / 8
      await session.send('Input.dispatchTouchEvent', {
        type: i ? 'touchMove' : 'touchStart',
        touchPoints: [{ x, y }],
      })
    }
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    })
  }
  test('touch moves PDF and YouTube by their handles without opening the viewer or following a link', async ({
    page: p,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'CDP touch gestures require Chromium')
    const ed = await setup(p)
    await p.click('#actions .mode')
    await p.fill(
      '#source',
      '[Agenda](attachments/test.pdf "wikigent-file")\n\n| H1 | H2 |\n| --- | --- |\n| Left | Right |\n\n[YouTube](https://youtu.be/M7lc1UVf-VE "wikigent-player")',
    )
    await p.click('#actions .mode')
    const left = ed.locator('td').first()
    const right = ed.locator('td').last()
    await expect(ed.locator('.file-chip')).toBeVisible()
    await dragGrip(
      p,
      ed.locator('.file-chip').locator('..').locator('.move-media'),
      left,
    )
    await expect(left.locator('.file-chip')).toHaveCount(1)
    await expect(p.locator('.pdf-viewer')).toHaveCount(0)
    const handle = ed.locator('.player-caption .move-media')
    await handle.scrollIntoViewIfNeeded()
    await dragGrip(p, handle, right)
    await expect(right.locator('.web-player iframe')).toHaveCount(1)
    await expect(ed.locator('.web-player')).toHaveCount(1)
  })
  test('touch moves an image from a cell to a checklist and undo restores it', async ({
    page: p,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'CDP touch gestures require Chromium')
    const ed = await setup(p)
    const cell = ed.locator('td').first()
    const task = ed.locator('li li p')
    await cell.drop({
      files: {
        name: 'mark.svg',
        mimeType: 'image/svg+xml',
        buffer: Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="48"/>',
        ),
      },
    })
    await cell.locator('img[src]').tap()
    const grip = cell.locator('.move-media')
    await expect(grip).toBeVisible()
    await dragGrip(p, grip, task)
    await expect(task.locator('img[src]')).toHaveCount(1)
    await expect(cell.locator('img[src]')).toHaveCount(0)
    const undo = p.locator('#tools [title="실행 취소"]')
    await undo.scrollIntoViewIfNeeded()
    await undo.tap()
    await expect(cell.locator('img[src]')).toHaveCount(1)
    await expect(task.locator('img[src]')).toHaveCount(0)
  })
})
