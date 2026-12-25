import { test, expect } from '@playwright/test'
import { checkLists } from '../ops/list-check.mjs'
for (const mobile of [false, true])
  test(
    'nested slash commands ' + (mobile ? 'touch' : 'desktop'),
    async ({ browser, baseURL }) => {
      test.setTimeout(75000)
      await checkLists(browser, {
        baseURL,
        owner: ['admin', 'test-only-12345'],
        mobile,
        evidence: process.env.WIKI_LIST_SHOTS
          ? '.cache/evidence/list91-' + (mobile ? 'touch' : 'desktop')
          : undefined,
      })
    },
  )

async function startList(p, source) {
  p.on('pageerror', (error) => {
    throw error
  })
  await p.goto('/')
  await p.fill('[name=name]', 'admin')
  await p.fill('[name=password]', 'test-only-12345')
  await p.click('#signin button')
  await p.waitForSelector('#library')
  await p.selectOption('#side .language select', 'en')
  await expect(p.locator('html')).toHaveAttribute('lang', 'en')
  await p.click('#library .create')
  await p.click('dialog [title=Markdown]')
  await p.click('#actions .mode')
  await p.fill('#source', source)
  await p.click('#actions .mode')
  const ed = p.locator('.wikicrew-md')
  await ed.waitFor()
  return ed
}

test('English menu switches just one nested item type, leaving neighboring items and checks intact', async ({
  page: p,
}) => {
  const ed = await startList(
    p,
    '- [x] Parent\n  - Alpha\n  - Omega\n- [ ] Later',
  )
  await ed.locator('p').filter({ hasText: 'Alpha' }).click()
  await p.keyboard.press('End')
  await p.keyboard.press('Enter')
  await p.keyboard.type('/ord')
  await expect(
    p.locator('.list-commands [data-command="ordered"]'),
  ).toContainText('Ordered list')
  await p.keyboard.press('Enter')
  await p.keyboard.insertText('Between')
  const check = async () => {
    await expect(ed.locator('li > div > ol > li > p')).toHaveText('Between')
    await expect(ed.locator('li > div > ul > li > p')).toHaveText([
      'Alpha',
      'Omega',
    ])
    await expect(ed.locator('input[type=checkbox]').first()).toBeChecked()
    await expect(ed.locator('input[type=checkbox]').last()).not.toBeChecked()
  }
  await check()
  await p.click('#actions .primary')
  await p.waitForSelector('.wikicrew-md[contenteditable=false]')
  await p.reload()
  await check()
})

test('commands in fresh checkboxes, keyboard navigation, code, quote and title', async ({
  page: p,
}) => {
  const ed = await startList(
    p,
    '- [ ] Work\n- [ ] Source\n- [ ] Example\n- [ ] Notes\n- [ ] Plan',
  )
  const at = async (label) => {
    await ed.locator('p').filter({ hasText: label }).first().click()
    await p.keyboard.press('End')
  }
  await at('Work')
  await p.keyboard.press('Enter')
  await p.keyboard.type('/')
  await expect(p.locator('.list-commands [data-command="task"]')).toBeVisible()
  await p.keyboard.press('ArrowDown')
  await p.keyboard.press('Enter')
  await p.keyboard.insertText('Plain')
  await expect(ed.locator('li:not([data-checked]) > p')).toHaveText('Plain')
  await at('Source')
  await p.keyboard.type(' /code')
  await p.keyboard.press('Enter')
  await p.keyboard.insertText('echo /task')
  await expect(p.locator('.list-commands')).toBeHidden()
  await expect(ed.locator('li code')).toHaveText('echo /task')
  await at('Example')
  await p.keyboard.type(' /quote')
  await p.keyboard.press('Enter')
  await p.keyboard.insertText('Inside quote')
  await expect(ed.locator('li blockquote')).toHaveText('Inside quote')
  await at('Notes')
  await p.keyboard.type(' /h2')
  await p.keyboard.press('Enter')
  await p.keyboard.insertText('Second level')
  await expect(ed.locator('li h2')).toHaveText('Second level')
  await at('Plan')
  await p.keyboard.press('Enter')
  await p.keyboard.type('/math')
  await p.keyboard.press('Enter')
  await expect(ed.locator('li .katex')).toBeVisible()
  await p.click('#actions .primary')
  await p.waitForSelector('.wikicrew-md[contenteditable=false]')
  await p.reload()
  await expect(ed.locator('li code').first()).toHaveText('echo /task')
  await expect(ed.locator('li blockquote')).toHaveText('Inside quote')
  await expect(ed.locator('li h2')).toHaveText('Second level')
  await expect(ed.locator('li .katex')).toBeVisible()
  await expect(ed.locator('li[data-checked]')).toHaveCount(6)
})
