import { test, expect } from '@playwright/test'

async function edit(p, source, encrypted = false) {
  p.on('pageerror', (err) => {
    throw err
  })
  await p.route('https://www.youtube-nocookie.com/**', (r) =>
    r.fulfill({ body: 'test video', contentType: 'text/html' }),
  )
  await p.goto('/')
  await p.fill('[name=name]', 'admin')
  await p.fill('[name=password]', 'test-only-12345')
  await p.click('#signin button')
  await p.click('#library .create')
  await p.fill('#new-title', 'Editor QA')
  if (encrypted) await p.click('.encrypt-toggle')
  await p.click('#create-page')
  if (encrypted) {
    for (let i = 0; i < 2; i++) {
      await p.fill('.vault-pad input', 'temp-password')
      for (const digit of '2345')
        await p.click('.vault-pad [data-digit="' + digit + '"]')
      await p.click('.vault-pad .primary')
    }
  }
  await p.click('#actions .mode')
  await p.fill('#source', source)
  await p.click('#actions .mode')
  const ed = p.locator('.wikigent-md')
  await expect(ed).toHaveAttribute('contenteditable', 'true')
  return ed
}
async function save(p) {
  await p.click('#actions .primary')
  await p.waitForSelector('#actions [title=편집]')
  await p.reload()
  await p.waitForSelector('.wikigent-md[contenteditable=false]')
}
const table = '| A | B |\n|---|---|\n| one | two |\n\nOutside'
test('Enter, Shift-Enter, repeated blank lines and mobile beforeinput stay inside one cell', async ({
  page: p,
}) => {
  const ed = await edit(p, table)
  const cell = ed.locator('td').first()
  await cell.locator('p').click()
  await p.keyboard.press('End')
  await p.keyboard.press('Enter')
  await p.keyboard.insertText('두 번째')
  await expect(cell).toContainText('두 번째', { timeout: 1700 })
  await p.keyboard.press('Shift+Enter')
  await p.keyboard.press('Enter')
  await p.keyboard.type('4th')
  await ed.evaluate((el) =>
    el.dispatchEvent(
      new InputEvent('beforeinput', {
        inputType: 'insertParagraph',
        cancelable: true,
        bubbles: true,
      }),
    ),
  )
  await p.keyboard.type('5th')
  await expect(cell.locator('br:not(.ProseMirror-trailingBreak)')).toHaveCount(
    4,
  )
  const header = ed.locator('th p').last()
  await header.click()
  await p.keyboard.press('End')
  await p.keyboard.press('Enter')
  await p.keyboard.type('Header')
  await expect(header).toContainText('Header')
  await expect(p.locator('#meta')).toContainText('자동 저장됨')
  await p.click('#actions .mode')
  await expect(p.locator('#source')).toHaveValue(
    /one<br>두 번째<br><br>4th<br>5th/,
  )
  await p.click('#actions .mode')
  await expect(cell.locator('br:not(.ProseMirror-trailingBreak)')).toHaveCount(
    4,
  )
  await save(p)
  expect(await cell.locator('p').innerText()).toBe('one\n두 번째\n\n4th\n5th')
  expect(await header.innerText()).toBe('B\nHeader')
  await expect(ed.locator('td').last()).toHaveText('two')
  await expect(ed.locator(':scope > p').first()).toHaveText('Outside')
})

test('move an independent Mermaid into a cell, then into a checklist, preserving source and styles', async ({
  page: p,
}) => {
  const source = 'flowchart LR\n A[시작] -->|ok| B[끝]'
  const ed = await edit(
    p,
    '~~~mermaid\n' + source + '\n~~~\n\n' + table + '\n\n- [ ] Target',
  )
  const start = ed.locator('.block .embed-preview')
  const cell = ed.locator('td').last()
  const task = ed.locator('li p')
  await expect(start.locator('iframe')).toHaveAttribute('style', /aspect-ratio/)
  await start.dragTo(cell, { steps: 10 })
  await expect(cell.locator('.cell-block')).toHaveCount(1)
  await expect(ed.locator('.block')).toHaveCount(0)
  await expect(cell.locator('.cell-block iframe')).toHaveAttribute(
    'style',
    /aspect-ratio/,
  )
  await cell.locator('.cell-block').hover()
  await cell.locator('.move-media').dragTo(task, { steps: 10 })
  await expect(cell.locator('.cell-block')).toHaveCount(0)
  await expect(task.locator('.cell-block')).toHaveCount(1)
  await expect(task.locator('.cell-block iframe')).toHaveAttribute(
    'style',
    /aspect-ratio/,
  )
  await task.locator('.cell-block').hover()
  await task.locator('[title="코드 편집"]').click()
  await expect(p.locator('#body textarea')).toHaveValue(source)
  await p.click('#body .primary')
  await save(p)
  await expect(ed.locator('.cell-block')).toHaveCount(1)
  await expect(
    task.frameLocator('iframe').locator('svg').first(),
  ).toContainText('시작')
  await expect(cell).toHaveText('two')
})
test('PDF, Office files and inline player can be dragged without triggering a download or preview', async ({
  page: p,
}) => {
  test.setTimeout(65000)
  const names = [
    'guide.pdf',
    'note.doc',
    'v2.docx',
    'talk.ppt',
    'show.pptx',
    'list.xlsx',
  ]
  const links = names.map(
    (name) => '[' + name + '](attachments/' + name + ' "wikigent-file")',
  )
  const ed = await edit(
    p,
    links.join(' ') +
      '\n\n' +
      table +
      '\n\n- [ ] Goal\n\n[YouTube](https://youtu.be/M7lc1UVf-VE?t=45 "wikigent-player")',
  )
  const cell = ed.locator('td').first()
  const task = ed.locator('li p')
  const downloads = []
  p.on('download', (d) => downloads.push(d.suggestedFilename()))
  for (const [i, name] of names.entries()) {
    const file = ed.locator('.file-chip').filter({ hasText: name }).first()
    const target = i % 2 ? task : cell
    const start = i % 2 ? file.locator('..').locator('.move-media') : file
    await start.dragTo(target, { steps: 9 })
    await expect(
      target.locator('.file-chip').filter({ hasText: name }),
    ).toHaveCount(1)
    await expect(p.locator('.pdf-viewer')).toHaveCount(0)
  }
  await expect(ed.locator('.file-chip')).toHaveCount(names.length)
  expect(downloads).toEqual([])
  const player = ed.locator('.web-player')
  await expect(player.locator('iframe')).toHaveAttribute('src', /start=45/)
  await expect(ed.locator('.load-player')).toHaveCount(0)
  await player
    .locator('.move-media')
    .dragTo(ed.locator('td').last(), { steps: 12 })
  await expect(ed.locator('td .web-player iframe')).toHaveCount(1)
  await save(p)
  await expect(cell.locator('.file-chip')).toHaveCount(3)
  await expect(task.locator('.file-chip')).toHaveCount(3)
  await expect(ed.locator('td .web-player iframe')).toHaveAttribute(
    'src',
    /start=45/,
  )
  await expect(ed.locator('.web-player')).toHaveCount(1)
})
test('pasting CRLF preserves empty lines and table structure', async ({
  page: p,
}) => {
  const ed = await edit(p, table)
  const target = ed.locator('td p').first()
  await target.click()
  await p.keyboard.press('End')
  await ed.evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text/plain', '1\r\n2\n\n3')
    el.dispatchEvent(
      new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    )
  })
  await expect(
    target.locator('br:not(.ProseMirror-trailingBreak)'),
  ).toHaveCount(3)
  await p.keyboard.press('Tab')
  await p.keyboard.type('next')
  await save(p)
  expect(await target.innerText()).toBe('one1\n2\n\n3')
  await expect(ed.locator('td').last()).toContainText('next')
})

test('decrypted documents wait for consent before requesting the external video', async ({
  page: p,
}) => {
  let hits = 0
  p.on('request', (r) => {
    if (r.url().startsWith('https://www.youtube-nocookie.com/')) hits++
  })
  const ed = await edit(
    p,
    '[YouTube](https://youtu.be/M7lc1UVf-VE "wikigent-player")',
    true,
  )
  await expect(ed.locator('.load-player')).toBeVisible()
  await expect(ed.locator('.web-player iframe')).toHaveCount(0)
  expect(hits).toBe(0)
  await ed.locator('.load-player').click()
  await expect.poll(() => hits).toBe(1)
})
test('moving a diagram to the end preserves the fence and leaves a visible typing position', async ({
  page: p,
}) => {
  const ed = await edit(
    p,
    '~~~mermaid\nflowchart LR\n A --> B\n~~~\n\nIntro\n\nEnd',
  )
  const preview = ed.locator('.embed-preview')
  const end = ed.locator(':scope > p').filter({ hasText: 'End' })
  async function move() {
    // Undo recreates the sandbox. Wait for its dimensions before hovering.
    await expect(preview.locator('iframe')).toHaveAttribute(
      'style',
      /aspect-ratio/,
    )
    await preview.hover()
    const { height } = await end.boundingBox()
    await ed
      .locator('.move-media')
      .dragTo(end, { targetPosition: { x: 18, y: height - 3 }, steps: 10 })
    await expect(ed.locator(':scope > p + .block')).toHaveCount(1)
  }
  await move()
  await p.keyboard.press('ControlOrMeta+z')
  await expect(ed.locator(':scope > .block + p').first()).toHaveText('Intro')
  await move()
  await p.keyboard.type('after')
  await expect(ed.locator(':scope > .block + p').first()).toHaveText('after')
  await p.click('#actions .mode')
  await expect(p.locator('#source')).toHaveValue(
    /End\s+[^\w]+mermaid\nflowchart LR\n A --> B\n[^\w]+after/,
  )
})
test('insert in the middle of a cell, then preserve an empty last line through reload', async ({
  page: p,
}) => {
  const ed = await edit(p, table)
  const cell = ed.locator('td p').first()
  await cell.click()
  await p.keyboard.press('End')
  await p.keyboard.press('ArrowLeft')
  await p.keyboard.press('Enter')
  await p.keyboard.insertText('가')
  await p.keyboard.press('End')
  await p.keyboard.press('Enter')
  await p.keyboard.press('Enter')
  await save(p)
  await expect(cell.locator('br[data-cell-break]')).toHaveCount(3)
  await expect(cell).toHaveText('on가e')
  await expect(ed.locator('td').last()).toHaveText('two')
})
test('consecutive Korean lines survive Shift+Enter without an extra delayed break', async ({
  page: p,
}) => {
  const ed = await edit(
    p,
    '| 작업 | 참고 자료 |\n| --- | --- |\n| 설계 |  |\n\nAfter',
  )
  const cell = ed.locator('td p').first()
  await cell.click()
  await p.keyboard.press('End')
  await p.keyboard.press('Enter')
  await p.keyboard.insertText('구현')
  await p.keyboard.press('Shift+Enter')
  await p.keyboard.insertText('검증')
  await expect(p.locator('#meta')).toContainText('자동 저장됨')
  expect(await cell.innerText()).toBe('설계\n구현\n검증')
  await save(p)
  expect(await cell.innerText()).toBe('설계\n구현\n검증')
})

test('math, date and encrypted block move into the table and reopen with the original content', async ({
  page: p,
}) => {
  test.setTimeout(50000)
  const ed = await edit(
    p,
    '~~~math\nx^2+y^2\n~~~\n\n![Review](#wikigent-date-2027-01-09T15:00)\n\n' +
      table,
  )
  const cell = ed.locator('td').first(),
    target = ed.locator('td').last()
  await ed.locator('.block .katex').waitFor()
  await ed.locator('.block .embed-preview').dragTo(cell, { steps: 10 })
  await expect(cell.locator('.katex')).toHaveCount(1)
  await ed.locator('time .move-media').dragTo(target, { steps: 10 })
  await expect(target.locator('time')).toHaveAttribute(
    'datetime',
    '2027-01-09T15:00',
  )
  await ed.locator(':scope > p').filter({ hasText: 'Outside' }).click()
  await p.keyboard.press('End')
  await p.keyboard.press('Enter')
  await p.keyboard.type('/encrypt')
  await p.keyboard.press('Enter')
  await p.fill('.secret-dialog textarea', '**sealed memo**')
  const unlock = async () => {
    await p.fill('.secret-dialog input', 'only-test-secret')
    await p.press('.secret-dialog input', 'Enter')
  }
  await unlock()
  await ed.locator('.locked-block .move-media').dragTo(cell, { steps: 12 })
  await expect(cell.locator('.secret-open')).toBeVisible()
  await save(p)
  await expect(cell.locator('.katex')).toHaveCount(1)
  await expect(target.locator('time')).toHaveAttribute(
    'datetime',
    '2027-01-09T15:00',
  )
  await cell.locator('.secret-open').click()
  await unlock()
  await expect(p.locator('.secret-preview strong')).toHaveText('sealed memo')
})
