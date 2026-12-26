import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'

async function start(p, lang = 'ko') {
  await p.addInitScript(
    (value) => (localStorage.wikigentLanguage = value),
    lang,
  )
  await p.goto('/')
  await p.fill('[name=name]', 'admin')
  await p.fill('[name=password]', 'test-only-12345')
  await p.click('#signin button')
  await p.waitForSelector('#library')
  const tools = p.frameLocator('#visual')
  const frame = tools.frameLocator('.jodit-wysiwyg_iframe')
  const press = (item) =>
    test.info().project.use.isMobile ? item.tap() : item.click()
  const tool = (name) =>
    press(
      tools
        .locator(
          '.jodit-toolbar-button_' + name + ' .jodit-toolbar-button__button',
        )
        .first(),
    )
  const select = async (s) =>
    frame.locator(s).evaluate((n) => {
      n.ownerDocument.body.focus()
      n.ownerDocument.getSelection().selectAllChildren(n)
    })
  return { tools, frame, press, tool, select, view: p.frameLocator('#preview') }
}
test('HTML toolbar, undo, links, editable tables, local images, autosave and ZIP', async ({
  page: p,
}) => {
  const { tools, frame, press, tool, select, view } = await start(p)
  await p.click('#library .create')
  await expect(p.locator('#new-kind option[value=html]')).toHaveText('HTML')
  await p.selectOption('#new-kind', 'html')
  await p.fill('#new-title', '서식과 이미지')
  await p.click('#create-page')
  await expect(frame.locator('h1')).toBeVisible()
  await expect(tools.locator('.jodit-wysiwyg_iframe')).toHaveAttribute(
    'sandbox',
    'allow-same-origin',
  )
  await expect(
    tools.getByRole('button', { name: '굵게', exact: true }),
  ).toBeVisible()
  expect(
    await tools.locator('html').evaluate((n) => n.scrollWidth - n.clientWidth),
  ).toBeLessThanOrEqual(1)
  await select('h1')
  await p.keyboard.insertText('새 기록')
  await expect(frame.locator('h1')).toHaveText('새 기록')
  await select('p')
  await tool('bold')
  await expect(frame.locator('p strong')).toBeVisible()
  await tool('undo')
  await expect(frame.locator('p strong')).toHaveCount(0)
  await tool('redo')
  await expect(frame.locator('p strong')).toBeVisible()
  await select('h1')
  await tool('link')
  await tools.locator('input[name=url]').fill('https://example.org/notes')
  await press(tools.locator('.jodit-popup button[type=submit]'))
  await expect(frame.locator('h1 a')).toHaveAttribute(
    'href',
    'https://example.org/notes',
  )
  await frame.locator('p').click()
  await p.keyboard.press('End')
  await tool('table')
  await press(tools.locator('[role=gridcell][aria-label="2 by 2"]'))
  await expect(frame.locator('td')).toHaveCount(4)
  await press(frame.locator('td').first())
  await p.keyboard.insertText('첫 칸')
  await press(
    tools.locator(
      '.jodit-toolbar-button_addrow .jodit-toolbar-button__trigger',
    ),
  )
  await press(tools.locator('.jodit-toolbar-button_tableaddrowafter button'))
  await expect(frame.locator('tr')).toHaveCount(3)
  await frame.locator('p').last().click()
  await tool('image')
  const image = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+iJ2QAAAAASUVORK5CYII=',
    'base64',
  )
  await tools
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'dot.png', mimeType: 'image/png', buffer: image })
  await expect(frame.locator('img')).toBeVisible()
  await expect(p.locator('#meta')).toContainText('자동 저장됨', {
    timeout: 10000,
  })
  await p.reload()
  await expect(view.locator('h1 a')).toHaveText('새 기록')
  await expect(view.locator('strong').first()).toHaveText('내용을 입력하세요.')
  await expect(view.locator('td')).toHaveCount(6)
  await expect(view.locator('td').first()).toContainText('첫 칸')
  await expect(view.locator('td').first()).toHaveCSS(
    'border-top-style',
    'solid',
  )
  await expect
    .poll(() => view.locator('img').evaluate((img) => img.naturalWidth))
    .toBe(1)
  await p.click('#actions [title="파일 및 내보내기"]')
  const dl = p.waitForEvent('download')
  await p.click('[title="전체 ZIP 내보내기"]')
  const zip = unzipSync(readFileSync(await (await dl).path()))
  const path = Object.keys(zip).find((path) => /^media\/.*dot\.png$/.test(path))
  expect(Buffer.from(zip[path])).toEqual(image)
  const text = Buffer.from(zip['index.html']).toString()
  expect(text).toContain('src="' + path + '"')
  expect(text).not.toMatch(/blob:|\/site\/|jodit-|data-wc-/i)
})

test('HTML source switch retains page styles, scripts, events and local assets with scripting paused', async ({
  page: p,
}) => {
  const { tools, frame, select, view, tool } = await start(p, 'en')
  await p.click('#library .import')
  const files = p.waitForEvent('filechooser')
  await p.click('dialog button[title="Choose files"]')
  const source =
    '<!doctype html><html lang="en"><head><title>Notes</title><link rel="stylesheet" href="/style.css"><script>window.flag=123</script></head><body class="notes"><main data-id="42"><h1>Read</h1><p>Change</p><button onclick="this.textContent=window.flag">Test</button><div id="log"></div><script src="app.js"></script></main></body></html>'
  await (
    await files
  ).setFiles([
    { name: 'index.html', mimeType: 'text/html', buffer: Buffer.from(source) },
    {
      name: 'style.css',
      mimeType: 'text/css',
      buffer: Buffer.from('.notes h1{color:rgb(1, 100, 50)}'),
    },
    {
      name: 'app.js',
      mimeType: 'text/javascript',
      buffer: Buffer.from(
        'document.querySelector("#log").textContent="Running"',
      ),
    },
  ])
  await p.click('dialog button[title=Import]')
  await expect(view.locator('#log')).toHaveText('Running')
  await p.click('#actions .primary')
  await expect(frame.locator('h1')).toHaveCSS('color', 'rgb(1, 100, 50)')
  await expect(frame.locator('#log')).toBeEmpty()
  await expect(frame.locator('script, [onclick]')).toHaveCount(0)
  await expect(
    tools.locator('.jodit-toolbar-button_bold button').first(),
  ).toHaveAttribute('aria-label', 'Bold')
  await p.click('#actions .mode')
  await expect(p.locator('#source')).toHaveValue(source)
  await p.fill('#source', source.replace('Read', 'Source edit'))
  await p.click('#actions .mode')
  await expect(frame.locator('h1')).toHaveText('Source edit')
  await select('p')
  await tool('bold')
  await expect(frame.locator('strong')).toHaveText('Change')
  await p.click('#fullView')
  await expect(frame.locator('strong')).toBeVisible()
  await p.click('#fullView')
  await expect(p.locator('#fullView')).toHaveAttribute('aria-pressed', 'false')
  await expect
    .poll(() => p.evaluate(() => !!document.fullscreenElement))
    .toBe(false)
  await p.click('#actions .mode')
  await expect(p.locator('#source')).toHaveValue(/<strong>Change<\/strong>/)
  const raw = await p.inputValue('#source')
  expect(raw).toContain('href="/style.css"')
  expect(raw).toContain('onclick="this.textContent=window.flag"')
  expect(raw).toContain('<script src="app.js"></script>')
  expect(raw).toContain('<main data-id="42">')
  expect(raw).not.toMatch(/blob:|\/site\/|jodit-|data-wc-/i)
  await p.click('#actions .primary')
  await expect(view.locator('h1')).toHaveText('Source edit')
  await expect(view.locator('#log')).toHaveText('Running')
  await expect(view.locator('h1')).toHaveCSS('color', 'rgb(1, 100, 50)')
  await view.locator('button').click()
  await expect(view.locator('button')).toHaveText('123')
})

test('HTML heading, list, compact toolbar and save from the editing frame', async ({
  page: p,
}) => {
  const { frame, tools, select, tool, press, view } = await start(p)
  await p.click('#library .create')
  await p.selectOption('#new-kind', 'html')
  await p.click('#create-page')
  await expect(frame.locator('p')).toBeVisible()
  await select('p')
  await press(
    tools.locator(
      '.jodit-toolbar-button_paragraph .jodit-toolbar-button__trigger',
    ),
  )
  await press(tools.locator('.jodit-popup h2'))
  await expect(frame.locator('h2')).toHaveText('내용을 입력하세요.')
  await select('h2')
  // iOS WebKit's End key scrolls without collapsing the selection.
  await p.keyboard.press('ArrowRight')
  await p.keyboard.press('Enter')
  await p.keyboard.insertText('항목')
  if (await tools.locator('.jodit-toolbar-button_dots').isVisible())
    await tool('dots')
  await tool('ul')
  await expect(frame.locator('li')).toHaveText('항목')
  await frame.locator('li').click()
  await p.keyboard.press('Control+s')
  await expect(view.locator('h2')).toHaveText('내용을 입력하세요.')
  await expect(view.locator('li')).toHaveText('항목')
})
