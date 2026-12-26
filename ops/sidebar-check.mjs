import { expect } from '@playwright/test'

// Seed the navigation preferences of an older client in an isolated browser.
// Only the sidebar is exercised. No document writes are needed.
export async function checkSidebar(
  page,
  { user, password, mobile = false, evidence },
) {
  const click = (selector) =>
    mobile ? page.tap(selector) : page.click(selector)
  const branch = (type) => '[data-branch="' + type + '"]'
  const toggle = (type) => branch(type) + ' .branch-toggle'
  const check = async (type) => {
    const expanded = page.locator('.branch-toggle[aria-expanded="true"]')
    await expect(expanded).toHaveCount(type ? 1 : 0)
    await expect(page.locator('#side .tree-pages:not([hidden])')).toHaveCount(
      type ? 1 : 0,
    )
    if (type) {
      await expect(page.locator(toggle(type))).toHaveAttribute(
        'aria-expanded',
        'true',
      )
      await expect(page.locator(branch(type) + ' .tree-pages')).toBeVisible()
    }
  }
  await page.goto('/')
  await page.evaluate(
    ({ user, mobile }) => {
      localStorage.wikigentLanguage = mobile ? 'ko' : 'en'
      for (const type of ['all', 'mine', 'board', 'html']) {
        const key = 'wikigent-tree:' + user + (type === 'all' ? '' : ':' + type)
        localStorage.setItem(key, JSON.stringify({ hidden: false, folded: [] }))
      }
    },
    { user, mobile },
  )
  await page.fill('[name=name]', user)
  await page.fill('[name=password]', password)
  await click('#signin button')
  await page.waitForSelector('#library')
  try {
    if (mobile) await click('#menu')
    await check('all')
    for (const type of ['board', 'html', 'stars', 'md', 'all', 'mine']) {
      await click(toggle(type))
      await check(type)
    }
    await page.reload()
    if (mobile) await click('#menu')
    await check('mine')
    if (evidence) await page.locator('#side nav').screenshot({ path: evidence })
    await click(toggle('mine'))
    await check(null)
    await page.reload()
    if (mobile) await click('#menu')
    await page.waitForSelector('#tree-toggle')
    await check(null)
    for (const type of ['all', 'board', 'md']) {
      await click('[data-filter="' + type + '"]')
      if (mobile) await click('#menu')
      await check(type)
    }
    if (!mobile) {
      await page.focus(toggle('mine'))
      await page.keyboard.press('Enter')
      await check('mine')
      await expect(page.locator(toggle('mine'))).toBeFocused()
    }
  } finally {
    const token = await page.evaluate(() => localStorage.wikigent)
    await page.request.post('/api/logout', {
      headers: { Authorization: 'Bearer ' + token },
      data: {},
    })
  }
}
