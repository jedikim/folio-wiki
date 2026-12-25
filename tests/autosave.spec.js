import { test, expect } from '@playwright/test'
import { checkEditing } from '../ops/editing-check.mjs'

test('automatic saves, internal links, code panels, image archive and historic attachments', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(110000)
  await checkEditing(browser, {
    baseURL,
    account: ['admin', 'test-only-12345'],
  })
})

test('transient offline retry, same-tab typing during a save and two-tab conflicts', async ({
  page: p,
}) => {
  test.setTimeout(60000)
  await p.goto('/')
  await p.fill('[name=name]', 'admin')
  await p.fill('[name=password]', 'test-only-12345')
  await p.click('#signin button')
  await p.click('#library .create')
  await p.fill('dialog input', '자동 저장 경합')
  await p.click('dialog [title=Markdown]')
  await p.click('#actions [title=원문]')
  await p.fill('#source', '기준')
  await expect(p.locator('#meta')).toContainText('자동 저장됨')
  const stale = await p.context().newPage()
  await stale.goto(p.url())
  await stale.click('#actions [title=편집]')
  await stale.click('#actions [title=원문]')
  await expect(stale.locator('#source')).toHaveValue('기준')

  // Hold the first PUT while typing a newer value, then let the promise resolve.
  await p.evaluate(() => {
    const send = window.fetch
    window.fetch = async (url, options) => {
      if (options?.method === 'PUT' && !window.releaseRequest) {
        await new Promise((resolve) => {
          window.releaseRequest = resolve
        })
      }
      return send(url, options)
    }
  })
  await p.fill('#source', '이전 변경')
  await expect
    .poll(() => p.evaluate(() => typeof window.releaseRequest))
    .toBe('function')
  await p.fill('#source', '나중 변경')
  await p.evaluate(() => window.releaseRequest())
  await expect(p.locator('#meta')).toContainText('v3', { timeout: 10000 })
  await expect(p.locator('#source')).toHaveValue('나중 변경')
  await p.context().setOffline(true)
  await p.fill('#source', '재연결한 뒤 보일 본문')
  await expect(p.locator('#meta')).toContainText('저장 실패')
  await p.context().setOffline(false)
  await expect(p.locator('#meta')).toContainText('v4', { timeout: 12000 })
  await stale.fill('#source', '덮어쓰면 안 되는 값')
  await expect(stale.locator('#meta')).toContainText('최신 버전이 변경됐습니다')
  await expect(stale.locator('#source')).toHaveValue('덮어쓰면 안 되는 값')
  await stale.close()
  await p.reload()
  await expect(p.locator('.wikicrew-md')).toContainText('재연결한 뒤 보일 본문')
  await expect(p.locator('#meta')).toContainText('v4')
})

test('a lost creation response followed by new edits creates only one page', async ({
  page: p,
}) => {
  await p.goto('/')
  await p.fill('[name=name]', 'admin')
  await p.fill('[name=password]', 'test-only-12345')
  await p.click('#signin button')
  await p.click('#library .create')
  const title = 'lost response ' + Date.now()
  await p.fill('dialog input', title)
  await p.click('dialog [title=Markdown]')
  await p.click('#actions [title=원문]')
  await p.evaluate(() => {
    const send = window.fetch
    window.fetch = async (url, options) => {
      const response = await send(url, options)
      if (
        url === '/api/docs' &&
        options?.method === 'POST' &&
        response.ok &&
        !window.lost
      ) {
        window.lost = true
        throw new Error('lost response')
      }
      return response
    }
  })
  await p.fill('#source', '첫 저장')
  await expect(p.locator('#meta')).toContainText('저장 실패')
  await p.fill('#source', '다음 저장')
  await p.click('#actions [title=저장]')
  await expect(p.locator('.wikicrew-md')).toHaveText('다음 저장')
  await expect(p.locator('#meta')).toContainText('v2')
  await p.click('#crumb')
  await expect(
    p.locator('#list button.columns').filter({ hasText: title }),
  ).toHaveCount(1)
})

test('link shortcut preserves selected label and literal brackets in a code block', async ({
  page: p,
}) => {
  await p.goto('/')
  await p.fill('[name=name]', 'admin')
  await p.fill('[name=password]', 'test-only-12345')
  await p.click('#signin button')
  await p.click('#library .create')
  await p.fill('dialog input', '내부 링크 단축키')
  await p.click('dialog [title=Markdown]')
  await p.click('#actions [title=원문]')
  await p.fill('#source', '문서 바로가기\n\n~~~js\nconst array = \n~~~')
  await p.click('#actions [title="화면 편집"]')
  await p.locator('.wikicrew-md p').first().click()
  await p
    .locator('.wikicrew-md p')
    .first()
    .evaluate((el) => {
      const r = document.createRange()
      r.selectNodeContents(el)
      const s = getSelection()
      s.removeAllRanges()
      s.addRange(r)
    })
  await p.keyboard.press('Control+k')
  await expect(p.locator('dialog .choices')).toBeVisible()
  await p.click('dialog [title="외부 링크"]')
  await p.fill('dialog input', 'https://example.org')
  await p.keyboard.press('Enter')
  await expect(p.locator('.wikicrew-md a')).toHaveText('문서 바로가기')
  await p.locator('.wikicrew-md code').click()
  await p.keyboard.type('[[')
  await expect(p.locator('dialog')).toBeHidden()
  await expect(p.locator('.wikicrew-md code')).toContainText('[[')
})
