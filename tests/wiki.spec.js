import { test, expect } from '@playwright/test'
import { zipSync, unzipSync } from 'fflate'
import { readFileSync } from 'node:fs'
const button = (p, name) => p.getByRole('button', { name, exact: true }).first()
const click = (p, name) => button(p, name).click()
async function login(p) {
  p.on('pageerror', (e) => {
    // The opaque draw.io iframe reports a permission denial in Firefox.
    // Assert actual save, XML, PNG and reopen below while keeping isolation enabled.
    if (
      e.name === 'SecurityError' &&
      p.context().browser().browserType().name() === 'firefox' &&
      p.frames().some((f) => f.url().includes('/draw/'))
    ) {
      console.warn('Firefox sandbox denied access inside draw.io:', e.message)
      return
    }
    throw e
  })
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 230))
  })
  await p.goto('/')
  await p.fill('[name=name]', 'admin')
  await p.fill('[name=password]', 'test-only-12345')
  await click(p, '로그인')
  await p.waitForSelector('#library')
}
test('Markdown, slash menu, Mermaid, files, public URL and revocation', async ({
  page: p,
  browser,
}) => {
  await login(p)
  await click(p, '새 문서')
  await p.fill('#new-title', '설계 기록')
  await p.click('#create-page')
  const content = p.locator('.wikigent-md')
  await content.pressSequentially('hello')
  await content.press('Enter')
  await content.pressSequentially('/mer')
  await p.click('.milkdown-slash-menu [data-index]:has-text("Mermaid")')
  await expect(
    p.frameLocator('[title=Mermaid][src]').locator('svg'),
  ).toBeVisible()
  await click(p, '저장')
  await expect(content).toContainText('hello')
  await expect(
    p.frameLocator('[title=Mermaid][src]').locator('svg'),
  ).toBeVisible()
  await click(p, '공유')
  await click(p, '공개 링크 만들기')
  const link = await p.locator('dialog input').inputValue()
  const guest = await browser.newPage()
  await guest.goto(link)
  await expect(guest.locator('.wikigent-md')).toContainText('hello')
  await expect(button(guest, '편집')).toHaveCount(0)
  await click(p, '공유 해제')
  await guest.reload()
  await expect(guest.locator('#desk')).toContainText('유효하지 않습니다')
  await guest.close()
  await click(p, '파일 및 내보내기')
  const pending = p.waitForEvent('download')
  await click(p, '전체 ZIP 내보내기')
  const zip = unzipSync(readFileSync(await (await pending).path()))
  expect(Buffer.from(zip['index.md']).toString()).toContain('```mermaid')
})
test('HTML with JavaScript, visual edit, original source and isolation', async ({
  page: p,
}) => {
  await login(p)
  await click(p, '가져오기')
  const choose = p.waitForEvent('filechooser')
  await click(p, '파일 선택')
  await (
    await choose
  ).setFiles([
    {
      name: 'index.html',
      mimeType: 'text/html',
      buffer: Buffer.from(
        '<h1>Original</h1><div id="log"></div><script src="app.js"></script>',
      ),
    },
    {
      name: 'app.js',
      mimeType: 'text/javascript',
      buffer: Buffer.from(
        'try {parent.localStorage.wikigent;log.textContent="unsafe"} catch {log.textContent="isolated"}',
      ),
    },
  ])
  await p.click('dialog button[title=가져오기]')
  const view = p.frameLocator('#preview')
  await expect(view.locator('#log')).toHaveText('isolated')
  await click(p, '편집')
  const h = p
    .frameLocator('#visual')
    .frameLocator('.jodit-wysiwyg_iframe')
    .locator('h1')
  await h.click()
  await p.keyboard.press('End')
  await p.keyboard.type(' changed')
  await click(p, '저장')
  await expect(view.locator('h1')).toContainText('changed')
  await expect(view.locator('#log')).toHaveText('isolated')
  await click(p, '편집')
  await click(p, '원문')
  await expect(p.locator('#source')).toHaveValue(/app.js/)
})
test('mobile editing and reading', async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 844 })
  await login(p)
  await click(p, '새 문서')
  await p.click('#create-page')
  await p.locator('.wikigent-md').fill('모바일에서 작성')
  await click(p, '저장')
  await expect(p.locator('.wikigent-md')).toContainText('모바일에서 작성')
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})
test('self-hosted draw.io inserts editable XML and a rendered PNG', async ({
  page: p,
}) => {
  await login(p)
  await click(p, '새 문서')
  await p.click('#create-page')
  await click(p, 'draw.io')
  const frame = p.frameLocator('dialog iframe')
  await frame.locator('.geSidebar .geItem').first().click({ timeout: 12000 })
  await click(p, '다이어그램 저장')
  await expect(p.locator('.wikigent-md img[alt="draw.io"]')).toBeVisible()
  await click(p, '저장')
  await p.waitForSelector('#actions [title="편집"]')
  await click(p, '파일 및 내보내기')
  const pending = p.waitForEvent('download')
  await click(p, '전체 ZIP 내보내기')
  const files = unzipSync(readFileSync(await (await pending).path()))
  const xml = Object.keys(files).find((x) => x.endsWith('.drawio'))
  expect(Buffer.from(files[xml]).toString()).toMatch(/<mx(file|GraphModel)/)
  expect(files[xml + '.png'].length).toBeGreaterThan(100)
  await p.click('#close')
  await click(p, '편집')
  await p.locator('img[alt="draw.io"]').dblclick()
  await expect(frame.locator('.geDiagramContainer svg').first()).toBeVisible({
    timeout: 10000,
  })
})

test('ZIP Markdown import, exact export and visual text edits', async ({
  page: p,
}) => {
  await login(p)
  await p.click('#library .import')
  const choice = p.waitForEvent('filechooser')
  await p.click('[title="ZIP 열기"]')
  const text = '# 문서\r\n\r\n**중요**\r\n\r\n![sample](images/test.svg)\r\n'
  const contents = {
    'folder/start.md': Buffer.from(text),
    'folder/images/test.svg': Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>',
    ),
  }
  await (
    await choice
  ).setFiles({
    name: 'sample.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync(contents)),
  })
  await p.click('dialog [title="가져오기"]')
  await expect(p.locator('.wikigent-md strong')).toHaveText('중요')
  await expect
    .poll(() =>
      p.locator('.wikigent-md img[src]').evaluate((i) => i.naturalWidth),
    )
    .toBe(10)
  await click(p, '파일 및 내보내기')
  const pending = p.waitForEvent('download')
  await click(p, '전체 ZIP 내보내기')
  const files = unzipSync(readFileSync(await (await pending).path()))
  for (const [key, value] of Object.entries(contents))
    expect(Buffer.from(files[key])).toEqual(value)
  await p.click('#close')
  await click(p, '편집')
  await p.locator('.wikigent-md h1').click()
  await p.keyboard.press('End')
  await p.keyboard.type(' Updated')
  await click(p, '저장')
  await p.waitForSelector('#actions [title=편집]')
  await expect(p.locator('.wikigent-md h1')).toContainText('Updated')
  await expect(p.locator('.wikigent-md strong')).toHaveText('중요')
})
