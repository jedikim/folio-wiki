import { expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { unzipSync } from 'fflate'
import { readFile } from 'node:fs/promises'

// Run with a disposable account. All edits below are confined to this test's pages.
export async function checkEditing(browser, { baseURL, account, evidence }) {
  const p = await browser.newPage({
    baseURL,
    viewport: { width: 1390, height: 900 },
  })
  const prefix = '작업 확인 ' + randomUUID().slice(0, 9)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(11000)
  await p.goto('/')
  await p.fill('[name=name]', account[0])
  await p.fill('[name=password]', account[1])
  await p.click('#signin button')
  await p.waitForSelector('#library')
  const headers = {
    Authorization: 'Bearer ' + (await p.evaluate(() => localStorage.wikigent)),
  }
  const get = async (url) =>
    await (await p.request.get('/api/' + url, { headers })).json()
  const documentPath = () => 'docs/' + p.url().split('/').pop()
  const saved = async (rev) => {
    await expect(p.locator('#meta')).toContainText('자동 저장됨', {
      timeout: 10000,
    })
    if (rev) await expect(p.locator('#meta')).toContainText('v' + rev)
  }
  const create = async (kind, title) => {
    await p.goto('/')
    await p.click('#library .create')
    await p.fill('#new-title', prefix + title)
    await p.selectOption('#new-kind', { label: kind })
    await p.click('#create-page')
    await p.waitForSelector('#actions [title=저장]')
  }
  const zip = async () => {
    const download = p.waitForEvent('download')
    await p.click('dialog [title="전체 ZIP 내보내기"]')
    return unzipSync(await readFile(await (await download).path()))
  }
  try {
    await create('HTML', ' HTML')
    const frame = p
      .frameLocator('#visual')
      .frameLocator('.jodit-wysiwyg_iframe')
    await frame.locator('h1').click()
    await p.keyboard.insertText('자동 저장')
    await saved(1)
    const html = p.url()
    await p.reload()
    await expect(p.frameLocator('#preview').locator('h1')).toContainText(
      '자동 저장',
    )
    await create('Markdown', ' Markdown')
    const ed = p.locator('.wikigent-md')
    await ed.click()
    await p.keyboard.type('[[')
    await expect(p.locator('dialog .choices')).toBeVisible()
    await p.fill('dialog input', prefix)
    if (evidence)
      await p.locator('dialog').screenshot({ path: evidence + '-links.png' })
    await p.keyboard.press('Enter')
    await expect(ed.locator('a').first()).toHaveAttribute('href', html)
    await expect(ed).not.toContainText('[[')
    await saved(1)
    const path = documentPath(),
      id = path.slice(5)
    await p.click('#tools [title=링크]')
    await expect(p.locator('.choices')).toContainText(prefix + ' HTML')
    await p.click('dialog [title="외부 링크"]')
    await p.fill('dialog input', 'https://example.org/wiki')
    await p.click('dialog [title="삽입"]')
    await expect(ed.locator('a[href="https://example.org/wiki"]')).toHaveCount(
      1,
    )
    await p.click('#actions [title=원문]')
    await expect(p.locator('#source')).toBeVisible()
    const original = await p.inputValue('#source')
    expect(original).toContain(html)
    expect(original).toContain('https://example.org/wiki')
    await p.fill(
      '#source',
      original +
        '\n\n~~~mermaid\nflowchart LR\nA-->B\n~~~\n\n뒤 문장\n\n~~~js\nconst x = "구문";\n~~~\n',
    )
    await p.click('#actions [title="화면 편집"]')
    const first = ed.locator('.block').first(),
      last = ed.locator('.block').last()
    await expect(first.frameLocator('iframe').locator('svg')).toBeVisible()
    await first.locator('.embed-preview').click()
    await first.locator('[title="코드 편집"]').click()
    await first
      .locator('code')
      .evaluate((c) =>
        getSelection().collapse(c.firstChild, c.textContent.length),
      )
    await p.keyboard.insertText('-->Final')
    await saved()
    await expect(first.locator('pre')).toBeVisible()
    await expect
      .poll(() =>
        first
          .locator('code')
          .evaluate((c) => c.contains(getSelection().anchorNode)),
      )
      .toBeTruthy()
    await ed.locator('p').filter({ hasText: '뒤 문장' }).click()
    await expect(first.locator('pre')).toBeHidden()
    await expect(first.frameLocator('iframe').locator('svg')).toContainText(
      'Final',
    )
    await expect(last.locator('.code-token').first()).toBeVisible()
    await last.locator('code').hover()
    await last.locator('[title=언어]').click()
    await p.fill('dialog input', 'type')
    if (evidence)
      await p
        .locator('dialog')
        .screenshot({ path: evidence + '-languages.png' })
    await p.click('[data-language=typescript]')
    await expect(last.locator('code')).toHaveAttribute(
      'data-language',
      'typescript',
    )
    await saved()
    await p.reload()
    await expect(
      ed.locator('code[data-language=typescript] .code-token').first(),
    ).toBeVisible()
    await expect(ed.locator('a').first()).toHaveAttribute('href', html)
    if (evidence)
      await p.locator('#document').screenshot({ path: evidence + '-page.png' })
    await p.click('#actions [title=편집]')
    const picker = p.waitForEvent('filechooser')
    await p.click('#tools [title=이미지]')
    const content = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="80"><rect width="100%" height="100%" fill="teal"/></svg>',
    )
    await (
      await picker
    ).setFiles({
      name: '이미지.svg',
      mimeType: 'image/svg+xml',
      buffer: content,
    })
    const image = ed.locator('.media-block')
    await expect(image).toBeVisible()
    await saved()
    const withImage = await get(path)
    const file = withImage.files.find((f) => f.path.endsWith('.svg')).path
    await p.click('#actions [title=원문]')
    await expect(p.locator('#source')).toBeVisible()
    const md = await p.inputValue('#source')
    await p.fill('#source', md + '\n\n![copy](' + file + ')\n')
    await p.click('#actions [title="화면 편집"]')
    await expect(image).toHaveCount(2)
    await expect(first.frameLocator('iframe').locator('svg')).toContainText(
      'Final',
    )
    await expect
      .poll(() =>
        image
          .first()
          .locator('img')
          .evaluate((e) => e.naturalWidth),
      )
      .toBe(180)
    const removeImage = async () => {
      await image.first().locator('img').click()
      await image.first().locator('[title="블록 삭제"]').click()
      await saved()
      await p.click('#actions [title="파일 및 내보내기"]')
    }
    await removeImage()
    await expect(p.locator('dialog .filelist')).toContainText(file)
    expect(Object.keys(await zip())).toContain(file)
    await p.click('#close')
    await removeImage()
    await expect(p.locator('dialog .unused-images')).toContainText(file)
    await expect(p.locator('dialog .filelist')).not.toContainText(file)
    expect(Object.keys(await zip())).not.toContain(file)
    if (evidence)
      await p.locator('dialog').screenshot({ path: evidence + '-media.png' })
    await p.click('#close')
    await p.reload()
    await expect(image).toHaveCount(0)
    const current = await get(path)
    const restore = await p.request.post(
      '/api/review/' + id + '/versions/' + withImage.revision,
      { headers, data: { action: 'restore', revision: current.revision } },
    )
    expect(restore.status()).toBe(200)
    await p.reload()
    await expect(image).toHaveCount(1)
    const restored = await get(path)
    expect(
      await (
        await p.request.get(
          restored.base +
            file.split('/').map(encodeURIComponent).join('/') +
            '?raw',
        )
      ).body(),
    ).toEqual(content)
    expect(errors).toEqual([])
    console.log(
      'PASS autosave HTML + MD, link chooser, Mermaid, highlighting, duplicate image, ZIP and byte-identical version restore',
    )
  } finally {
    for (const doc of await get('docs')) {
      if (
        doc.owner !== account[0] ||
        ![prefix + ' HTML', prefix + ' Markdown'].includes(doc.title)
      )
        continue
      expect(
        (
          await p.request.delete('/api/docs/' + doc.id, {
            headers,
            data: { revision: doc.revision },
          })
        ).ok(),
      ).toBeTruthy()
    }
    await p.request.post('/api/logout', { headers, data: {} })
    await p.close()
  }
}
