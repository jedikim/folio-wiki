import { test, expect } from '@playwright/test'
import { zipSync } from 'fflate'
async function signIn(p) {
  await p.goto('/')
  await p.fill('[name=name]', 'admin')
  await p.fill('[name=password]', 'test-only-12345')
  await p.click('#signin button')
  await p.waitForSelector('#library')
}
async function create(p, name, text) {
  await p.click('#library .create')
  await p.fill('#new-title', name)
  await p.click('#create-page')
  await p.locator('.wikigent-md').fill(text)
  await p.click('#actions [title=저장]')
  await p.waitForSelector('#actions [title=편집]')
}
test('languages on mobile, account and editor text, unchanged user content', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 375, height: 750 })
  await p.goto('/')
  await p.selectOption('#login select', 'en')
  await expect(p.locator('#signin button')).toHaveText('Sign in')
  await signIn(p)
  await expect(p.locator('#section-title')).toHaveText('All pages')
  await p.click('#library .create')
  await p.fill('#new-title', '새 문서')
  await p.click('#create-page')
  await p.locator('.wikigent-md').fill('제목')
  await p.click('[title=Save]')
  await p.waitForSelector('[title=Edit]')
  await p.click('#menu')
  await p.selectOption('#side select', 'ja')
  await p.waitForSelector('[title=編集]')
  await expect(p.locator('#title')).toHaveValue('새 문서')
  await expect(p.locator('.wikigent-md')).toHaveText('제목')
  await p.click('#actions [title=編集]')
  await expect(p.locator('#tools [title=チェックリスト]')).toBeAttached()
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
})
test('file and ZIP drops, inline media drop, checklist round trip', async ({
  page: p,
}) => {
  await signIn(p)
  await p.locator('#dropArea').drop({
    files: {
      name: 'notes.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from('# Dragged notes'),
    },
  })
  await p.click('dialog button[title=가져오기]')
  await expect(p.locator('.wikigent-md h1')).toHaveText('Dragged notes')
  await p.click('#actions [title=편집]')
  const ed = p.locator('.wikigent-md')
  await expect(ed).toHaveAttribute('contenteditable', 'true')
  await ed.press('Control+End')
  await ed.press('Enter')
  await ed.pressSequentially('/task')
  await p.click('.milkdown-slash-menu [data-index]:has-text("체크리스트")')
  await p.keyboard.type('Inspect drawing')
  await ed.locator('input[type=checkbox]').first().click()
  await ed.drop({
    files: {
      name: 'test.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="41" height="23"></svg>',
      ),
    },
  })
  await expect(ed.locator('img[src]')).toBeVisible()
  await p.click('#actions [title=저장]')
  await p.waitForSelector('#actions [title=편집]')
  await expect(ed.locator('input[type=checkbox]').first()).toBeChecked()
  await expect(ed).toContainText('Inspect drawing')
  await expect
    .poll(() => ed.locator('img[src]').evaluate((x) => x.naturalWidth))
    .toBe(41)
  if (await p.locator('#crumb').isVisible()) await p.click('#crumb')
  else {
    await p.click('#menu')
    await p.click('#side .home')
  }
  await p.locator('#dropArea').drop({
    files: {
      name: 'site.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(
        zipSync({
          'index.html': Buffer.from(
            '<h1>Drop</h1><script src="nested/file.js"></script>',
          ),
          'nested/file.js': Buffer.from(
            "document.querySelector('h1').textContent='ZIP active'",
          ),
        }),
      ),
    },
  })
  await p.click('dialog [title=가져오기]')
  await expect(p.frameLocator('#preview').locator('h1')).toHaveText(
    'ZIP active',
  )
})
test('page tree, favorites, body search, link, drag reparent and cycle prevention', async ({
  page: p,
  browserName,
}) => {
  await signIn(p)
  const parent = 'parent-' + browserName,
    child = 'child-' + browserName
  await create(p, parent, 'uniquecontent' + browserName)
  const parentID = p.url().split('/').pop()
  await p.click('#relations [title="즐겨찾기에 추가"]')
  await p.waitForSelector('#relations [title="즐겨찾기 해제"]')
  await p.click('#relations [title="하위 문서 추가"]')
  await p.fill('#new-title', child)
  await p.click('#create-page')
  await p.click('#tools [title="문서 연결"]')
  await p.locator('dialog button').filter({ hasText: parent }).click()
  await p.click('#actions [title=저장]')
  await p.waitForSelector('#actions [title=편집]')
  const childID = p.url().split('/').pop()
  await expect(p.locator('.wikigent-md a')).toHaveAttribute(
    'href',
    new RegExp(parentID + '$'),
  )
  await expect(p.locator('#relations')).toContainText(parent)
  const result = await p.evaluate(
    async ({ parentID, childID }) => {
      const headers = {
        Authorization: 'Bearer ' + localStorage.wikigent,
        'Content-Type': 'application/json',
      }
      const { revision } = await (
        await fetch('/api/docs/' + parentID, { headers })
      ).json()
      return (
        await fetch('/api/move', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            id: parentID,
            parent: childID,
            before: null,
            revision,
          }),
        })
      ).status
    },
    { parentID, childID },
  )
  expect(result).toBe(400)
  await p.click('[data-filter=stars]')
  await expect(p.locator('#list')).toContainText(parent)
  await expect(p.locator('#list')).not.toContainText(child)
  await p.click('[data-filter=all]')
  await p.click('[data-fold="' + parentID + '"]')
  await expect(p.locator('#list')).not.toContainText(child)
  await p.click('[data-fold="' + parentID + '"]')
  await expect(p.locator('#list')).toContainText(child)
  await p.fill('#finder input', 'uniquecontent' + browserName)
  await expect(p.locator('#list')).toContainText(parent)
  await p.fill('#finder input', '')
  await p.click('#library .create')
  const target = 'target-' + browserName
  await p.fill('#new-title', target)
  await p.click('#create-page')
  await p.click('#actions [title=저장]')
  await p.waitForSelector('#actions [title=편집]')
  await p.click('#crumb')
  const row = (name) =>
    p.locator('#list button.columns').filter({ hasText: name }).first()
  const moved = p.waitForResponse((r) => r.url().endsWith('/api/move'), {
    timeout: 6000,
  })
  await row(child).dragTo(row(target))
  expect((await moved).status()).toBe(200)
  await p.reload()
  await row(child).click()
  await expect(p.locator('#relations')).toContainText(target)
})
test('block handle drag reorders paragraphs and saves Markdown', async ({
  page: p,
}) => {
  // Crepe's paragraph handle only exists in the wide layout.
  if (p.viewportSize().width <= 720)
    await p.setViewportSize({ width: 1024, height: 768 })
  await signIn(p)
  await p.click('#library .create')
  await p.click('#create-page')
  const ed = p.locator('.wikigent-md')
  await ed.fill('Alpha')
  for (const txt of ['Bravo', 'Charlie']) {
    await ed.press('Enter')
    await p.keyboard.type(txt)
  }
  await ed.locator('p').nth(0).hover()
  const handle = p
    .locator(
      '.milkdown-block-handle[data-show=true] .operation-item:last-child',
    )
    .first()
  await expect(handle).toBeVisible()
  const point = await handle.boundingBox(),
    to = await ed.locator('p').last().boundingBox()
  await p.mouse.move(point.x + point.width / 2, point.y + point.height / 2)
  await p.mouse.down()
  await p.mouse.move(to.x + 12, to.y + to.height + 7, { steps: 18 })
  await p.mouse.move(to.x + 12, to.y + to.height + 8)
  await p.mouse.up()
  await expect(ed.locator('p').first()).toHaveText('Bravo')
  await p.click('#actions [title=저장]')
  await p.waitForSelector('#actions [title=편집]')
  await expect(ed.locator('p')).toHaveText(['Bravo', 'Charlie', 'Alpha'])
})
test('Chromium folder drop traverses more than 100 files without flattening', async ({
  page: p,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'uses Chromium file drag events')
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync } =
    await import('node:fs')
  const { tmpdir } = await import('node:os')
  const dir = mkdtempSync(tmpdir() + '/drop-project-')
  try {
    mkdirSync(dir + '/assets/deep', { recursive: true })
    for (let i = 0; i < 110; i++)
      writeFileSync(dir + '/assets/deep/' + i + '.txt', 'Entry ' + i)
    writeFileSync(
      dir + '/index.html',
      '<p>Loading</p><script src="assets/main.js"></script>',
    )
    writeFileSync(
      dir + '/assets/main.js',
      'fetch("/assets/deep/109.txt").then(r=>r.text()).then(t=>document.querySelector("p").textContent=t)',
    )
    await signIn(p)
    const channel = await p.context().newCDPSession(p)
    const box = await p.locator('#dropArea').boundingBox()
    for (const type of ['dragEnter', 'dragOver', 'drop']) {
      await channel.send('Input.dispatchDragEvent', {
        type,
        x: box.x + 25,
        y: box.y + 15,
        data: { items: [], files: [dir], dragOperationsMask: 1 },
      })
    }
    await expect(p.locator('dialog summary')).toContainText('112')
    await p.click('dialog [title=가져오기]')
    await expect(p.frameLocator('#preview').locator('p')).toHaveText(
      'Entry 109',
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
