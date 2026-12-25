import { expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'

export async function checkLists(
  browser,
  { baseURL, owner, mobile = false, evidence, readMarkdown },
) {
  const p = await browser.newPage({
    baseURL,
    viewport: mobile
      ? { width: 390, height: 840 }
      : { width: 1360, height: 850 },
    hasTouch: mobile,
    deviceScaleFactor: 2,
  })
  const title = '목록 편집 · ' + randomUUID().slice(0, 8)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(10000)
  let headers, id
  const click = (loc) => (mobile ? loc.tap() : loc.click())
  const editor = p.locator('.wikicrew-md')
  const paragraph = (text) =>
    editor.locator('p').filter({ hasText: text }).first()
  const atEnd = async (text) => {
    await click(paragraph(text))
    await p.keyboard.press('End')
  }
  const menu = p.locator('.list-commands[data-show=true]')
  const command = async (input, id, keyboard = false) => {
    await p.keyboard.insertText(input)
    const item = menu.locator('[data-command="' + id + '"]')
    await expect(item).toBeVisible()
    if (keyboard) await p.keyboard.press('Enter')
    else await click(item)
    await expect(menu).toHaveCount(0)
  }
  const save = async () => {
    await p.click('#actions [title=저장]')
    await p.waitForSelector('#actions [title=편집]')
    await p.reload()
    await p.waitForSelector('.wikicrew-md[contenteditable=false]')
  }
  const structure = async () => {
    const top = editor.locator(':scope > ul').first()
    await expect(top.locator(':scope > li').first()).toHaveAttribute(
      'data-checked',
      'true',
    )
    await expect(
      top
        .locator(':scope > li > div > ul > li[data-checked=false] > div > p')
        .first(),
    ).toHaveText('초안 작성')
    await expect(top.locator('ul > li > div > ol > li > p').first()).toHaveText(
      '자료 조사',
    )
    await expect(top.locator('ol > li > ul > li > p').first()).toHaveText(
      '인터뷰',
    )
    await expect(top.locator(':scope > li:not([data-checked]) > p')).toHaveText(
      '검토',
    )
    await expect(
      editor
        .locator(':scope > ol > li > ul > li[data-checked] > div > p')
        .first(),
    ).toHaveText('배포 확인')
  }
  try {
    await p.goto('/')
    await p.fill('[name=name]', owner[0])
    await p.fill('[name=password]', owner[1])
    await p.click('#signin button')
    await p.waitForSelector('#library')
    headers = {
      Authorization:
        'Bearer ' + (await p.evaluate(() => localStorage.wikicrew)),
    }
    const source =
      '- [x] 기획\n- 검토\n\n1. 발행\n\n## 비고\n\n- 준비\n- 다음 항목\n'
    const result = await p.request.post('/api/docs', {
      headers,
      data: {
        title,
        kind: 'md',
        entry: 'index.md',
        files: [
          { path: 'index.md', base64: Buffer.from(source).toString('base64') },
        ],
      },
    })
    expect(result.ok()).toBeTruthy()
    id = (await result.json()).id
    const path = '/api/docs/' + id
    const metadata = async () =>
      await (await p.request.get(path, { headers })).json()
    await p.goto('/d/' + id)
    await p.click('#actions [title=편집]')
    await atEnd('기획')
    await command(' /task', 'task', true)
    await p.keyboard.insertText('초안 작성')
    await command(' /번호', 'ordered')
    await p.keyboard.insertText('자료 조사')
    await command(' /bullet', 'bullet')
    await p.keyboard.insertText('인터뷰')
    await atEnd('발행')
    await command(' /체크', 'task')
    await p.keyboard.insertText('배포 확인')
    await structure()
    await atEnd('준비')
    await p.keyboard.press('Enter')
    if (mobile) await command('/indent', 'indent')
    else await p.keyboard.press('Tab')
    await p.keyboard.type('/task')
    await expect(menu.locator('[data-command=task]')).toBeVisible()
    await p.keyboard.press('Enter')
    await p.keyboard.insertText('검수')
    await expect(
      editor
        .locator('li li[data-checked] > div > p')
        .filter({ hasText: '검수' }),
    ).toHaveCount(1)
    if (mobile) await command(' /내어쓰기', 'outdent')
    else await p.keyboard.press('Shift+Tab')
    await expect(
      editor
        .locator(':scope > ul > li[data-checked] > div > p')
        .filter({ hasText: '검수' }),
    ).toHaveCount(1)
    if (mobile) await command(' /들여쓰기', 'indent')
    else await p.keyboard.press('Tab')
    await p.keyboard.insertText(' /')
    await expect(menu).toBeVisible()
    await expect
      .poll(() =>
        menu.evaluate((el) => {
          const box = el.getBoundingClientRect()
          return (
            box.left >= 0 &&
            box.right <= innerWidth &&
            box.top >= 0 &&
            box.bottom <= innerHeight
          )
        }),
      )
      .toBe(true)
    if (evidence)
      await p
        .locator('#desk')
        .screenshot({ path: evidence + '-menu.png', scale: 'css' })
    await p.keyboard.press('Escape')
    await expect(menu).toHaveCount(0)
    await expect(paragraph('검수')).toHaveText('검수 /')
    await p.keyboard.press('Backspace')
    await p.keyboard.press('Backspace')
    await p.keyboard.insertText(' https://example.org/guide')
    await expect(menu).toHaveCount(0)
    await expect(p.locator('#meta')).toContainText('자동 저장됨', {
      timeout: 11000,
    })
    const saved = await metadata()
    const md = await (
      await p.request.get(saved.base + saved.entry + '?raw')
    ).text()
    expect(md).not.toMatch(/\/(?:task|번호|bullet|체크)/)
    expect(md).toContain('[x] 기획')
    expect(md).toContain('[ ] 초안 작성')
    expect(md).toContain('//example.org/guide')
    if (readMarkdown) expect(await readMarkdown(id)).toBe(md)
    await p.reload()
    await p.waitForSelector('.wikicrew-md[contenteditable=false]')
    await structure()
    await expect(paragraph('검수')).toContainText('https://example.org/guide')
    if (evidence)
      await p
        .locator('#document')
        .screenshot({ path: evidence + '-nested.png', scale: 'css' })
    await p.click('#actions [title=편집]')
    await atEnd('다음 항목')
    await command(' /mermaid', 'mermaid')
    await expect(editor.locator('li .embed-preview iframe')).toHaveCount(1)
    await atEnd('검토')
    await command(' /table', 'table')
    await expect(editor.locator('li table.children')).toHaveCount(1)
    await editor.locator('th').first().click()
    await p.keyboard.insertText('담당자')
    await save()
    await structure()
    await expect(editor.locator('li th').first()).toHaveText('담당자')
    await expect(
      editor.frameLocator('li .embed-preview iframe').locator('svg'),
    ).toBeVisible()
    if (readMarkdown) {
      const text = await readMarkdown(id)
      expect(text).toContain('담당자')
      expect(text).toContain('mermaid')
    }
    if (evidence)
      await p
        .locator('#document')
        .screenshot({ path: evidence + '-embeds.png', scale: 'css' })
    expect(errors).toEqual([])
    console.log(
      'PASS',
      mobile ? 'touch' : 'desktop',
      'mixed nested lists, slash, Tab and Shift+Tab, URL, Escape, autosave, Mermaid and table',
    )
  } finally {
    try {
      if (id) {
        const path = '/api/docs/' + id
        const d = await (await p.request.get(path, { headers })).json()
        expect(d.owner === owner[0] && d.title === title).toBeTruthy()
        expect(
          (
            await p.request.delete(path, {
              headers,
              data: { revision: d.revision },
            })
          ).ok(),
        ).toBeTruthy()
      }
      if (headers) await p.request.post('/api/logout', { headers, data: {} })
    } finally {
      await p.close()
    }
  }
}
