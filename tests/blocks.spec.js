import { test, expect } from '@playwright/test'
const password = 'block-독립-1412'
const secret = 'quiet pastel memo 4627'
const packet = '.secret-dialog'
async function setup(p, lang = 'ko') {
  p.on('pageerror', (error) => {
    throw error
  })
  await p.goto('/')
  if (lang === 'en') await p.selectOption('#login select', 'en')
  await p.fill('[name=name]', 'admin')
  await p.fill('[name=password]', 'test-only-12345')
  await p.click('#signin button')
  await p.click('#library .create')
  await p.fill('#new-title', 'Design notes')
  await p.click('#create-page')
  return p.locator('.wikigent-md')
}
async function shot(p, selector, label) {
  if (process.env.SHOTS_BLOCKS)
    await p
      .locator(selector)
      .screenshot({ path: '.cache/evidence/block11-' + label + '.png' })
}
async function submit(p, value = password) {
  await p.fill(packet + ' input', value)
  await p.press(packet + ' input', 'Enter')
}
for (const touch of [false, true])
  test.describe(touch ? 'Touch' : 'Desktop', () => {
    test.use({
      hasTouch: touch,
      viewport: touch
        ? { width: 375, height: 812 }
        : { width: 1320, height: 880 },
    })
    test('English commands, private block, locked autosave and local preview', async ({
      page: p,
    }) => {
      test.setTimeout(55000)
      const en = touch
      const ed = await setup(p, en ? 'en' : 'ko')
      const action = (s) => (touch ? p.tap(s) : p.click(s))
      const leaks = []
      p.on('request', (req) => {
        const post = req.postData() || ''
        if (
          req.url().includes('example.invalid') ||
          post.includes(password) ||
          post.includes(secret)
        )
          leaks.push(req.method())
        if (/api\/docs/.test(req.url()) && post)
          for (const f of JSON.parse(post).files || []) {
            const raw = Buffer.from(f.base64, 'base64').toString()
            if (raw.includes(secret) || raw.includes(password))
              leaks.push('raw')
          }
      })
      await action('.wikigent-md')
      await p.keyboard.insertText('Public heading')
      await p.keyboard.press('Enter')
      await expect(ed.locator('p')).toHaveCount(2)
      await p.keyboard.type('/')
      const menu = p.locator(
        '.milkdown-slash-menu:not(.list-commands) [data-index]',
      )
      await expect(
        menu.filter({ hasText: en ? 'Table' : 'Table · 표' }),
      ).toHaveCount(1)
      await shot(
        p,
        '.milkdown-slash-menu:not(.list-commands)',
        en ? 'en' : 'ko',
      )
      await p.keyboard.type('encrypt')
      await expect(menu).toHaveCount(1)
      await expect(menu).toHaveText(en ? 'Encrypt' : 'Encrypt · 암호화')
      if (touch) await menu.tap()
      else await p.keyboard.press('Enter')
      await expect(p.locator('.secret-dialog')).toBeVisible()
      await shot(p, packet, en ? 'en-dialog' : 'ko-dialog')
      await p.fill(
        packet + ' textarea',
        '## ' +
          secret +
          '\n\n**review** ![remote](https://example.invalid/pic.png)',
      )
      await submit(p)
      await expect(ed.locator('.secret-open')).toBeVisible()
      await expect(p.locator(packet)).toHaveCount(0)
      await expect(p.locator('#meta')).toContainText(
        en ? 'Autosaved' : '자동 저장됨',
        { timeout: 10000 },
      )
      await p.reload()
      await action('.secret-open')
      await submit(p, 'wrong')
      await expect(p.locator('.secret-dialog .vault-error')).not.toBeEmpty()
      await submit(p)
      await expect(p.locator('.secret-preview h2')).toHaveText(secret)
      await expect(p.locator('.secret-preview strong')).toHaveText('review')
      await expect(p.locator('.secret-preview img')).toHaveCount(0)
      await expect(ed).not.toContainText(secret)
      await expect(p.locator(packet + ' .danger')).toHaveCount(0)
      await action(packet + ' .primary')
      await expect(p.locator(packet)).toHaveCount(0)
      await action('#actions .primary')
      await action('.secret-open')
      await submit(p)
      await action(packet + ' [title="' + (en ? 'Edit' : '편집') + '"]')
      await p.fill(packet + ' textarea', '**' + secret + ' update**')
      await action(packet + ' .primary')
      await expect(p.locator(packet)).toHaveCount(0)
      await action('#actions .mode')
      await p.waitForSelector('#source')
      const raw = await p.inputValue('#source')
      expect(raw).toContain('wikigent-encrypted')
      expect(raw).not.toContain(secret)
      expect(raw).toContain('Public heading')
      await action('#actions .mode')
      await action('#actions .primary')
      await expect(p.locator('#actions .mode')).toHaveCount(0)
      await p.reload()
      await action('.secret-open')
      await submit(p)
      await expect(p.locator('.secret-preview strong')).toContainText(
        '4627 update',
      )
      expect(leaks).toEqual([])
    })
  })
test('Korean alias on a nested checklist and removing an encrypted block', async ({
  page: p,
}) => {
  const ed = await setup(p)
  await p.click('#actions .mode')
  await p.fill('#source', '- [ ] Main\n  - Child')
  await p.click('#actions .mode')
  await ed.locator('li li p').first().click()
  await p.keyboard.press('End')
  await p.keyboard.type(' /')
  await expect(p.locator('.list-commands [data-command=table]')).toContainText(
    'Table · 표',
  )
  await p.keyboard.insertText('암호화')
  await p.click('.list-commands [data-command=encrypt]')
  await p.fill(packet + ' textarea', '**inside nested item**')
  await submit(p)
  await ed.locator('li li .secret-open').click()
  await submit(p)
  await expect(p.locator('.secret-preview strong')).toHaveText(
    'inside nested item',
  )
  p.once('dialog', (d) => d.accept())
  await p.click(packet + ' .danger')
  await expect(ed.locator('li li strong')).toHaveText('inside nested item')
  await expect(ed.locator('.secret-open')).toHaveCount(0)
})
test('encrypt selected text without losing surrounding content', async ({
  page: p,
}) => {
  const ed = await setup(p)
  await ed.fill('Hello SAMPLE tail')
  await ed.press('End')
  for (let i = 0; i < 5; i++) await p.keyboard.press('ArrowLeft')
  for (let i = 0; i < 6; i++) await p.keyboard.press('Shift+ArrowLeft')
  await p.click('#tools [title="암호화"]')
  await expect(p.locator(packet + ' textarea')).toHaveValue('SAMPLE')
  await submit(p)
  await expect(ed.locator('.secret-open')).toHaveCount(1)
  await p.click('#actions .mode')
  await p.waitForSelector('#source')
  const text = await p.inputValue('#source')
  expect(text).not.toContain('SAMPLE')
  expect(text).toContain('Hello')
  expect(text).toContain('tail')
})

test('two independent passwords, search and a shared read-only preview', async ({
  page: p,
  browser,
}) => {
  test.setTimeout(75000)
  const ed = await setup(p)
  await ed.fill('Meeting')
  const items = ['first line ' + secret, 'second line ' + secret]
  for (const [i, content] of items.entries()) {
    if (!i) {
      await p.keyboard.press('Enter')
      await expect(ed.locator('p')).toHaveCount(2)
    }
    await p.keyboard.type('/')
    await p.keyboard.insertText('암호화')
    await expect(
      p.locator('.milkdown-slash-menu:not(.list-commands) [data-index]'),
    ).toHaveCount(1)
    await p.keyboard.press('Enter')
    await p.fill(packet + ' textarea', content)
    await submit(p, password + i)
    await expect(ed.locator('.secret-open')).toHaveCount(i + 1)
  }
  await p.click('#actions .primary')
  await p.waitForSelector('#actions .share')
  const id = p.url().split('/').at(-1)
  const headers = {
    Authorization: 'Bearer ' + (await p.evaluate(() => localStorage.wikigent)),
  }
  const find = await p.request.post('/api/find', {
    headers,
    data: { query: secret },
  })
  expect(await find.json()).not.toContain(id)
  const info = await (
    await p.request.get('/api/docs/' + id, { headers })
  ).json()
  const raw = await (
    await p.request.get(info.base + info.entry + '?raw')
  ).text()
  expect(raw).not.toContain(secret)
  expect(raw).not.toContain(password)
  expect(raw.match(/WC1:/g)).toHaveLength(2)
  await p.click('#actions .share')
  await p.click('#modal [title="공개 링크 만들기"]')
  const guest = await browser.newPage()
  try {
    await guest.goto(await p.locator('#modal input').inputValue())
    const blocks = guest.locator('.secret-open')
    await expect(blocks).toHaveCount(2)
    for (const [i, content] of items.entries()) {
      await blocks.nth(i).click()
      await submit(guest, password + (1 - i))
      await expect(guest.locator('.secret-dialog .vault-error')).not.toBeEmpty()
      await submit(guest, password + i)
      await expect(guest.locator('.secret-preview')).toHaveText(content)
      await expect(
        guest.locator('.secret-dialog .danger,.secret-dialog [title="편집"]'),
      ).toHaveCount(0)
      await guest.keyboard.press('Escape')
      await expect(guest.locator('.secret-dialog')).toHaveCount(0)
      await expect(guest.locator('body')).not.toContainText(secret)
    }
  } finally {
    await guest.close()
  }
})
