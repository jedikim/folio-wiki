import { expect } from '@playwright/test'
import { randomUUID, randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'

// Use a new, uniquely titled document. Cleanup only if both the ID and title
// match the case we created. No test credentials or derived keys are logged.
export async function checkVault(
  browser,
  { baseURL, owner, mobile = false, evidence, checkMcp, language = 'ko' },
) {
  const name = 'Vault QA ' + randomUUID().slice(0, 10)
  const note = 'secret-body-' + randomUUID()
  const file = 'secret-file-' + randomUUID() + '.png'
  const base = '공' + randomBytes(5).toString('hex').slice(0, 9)
  const prefix = mobile ? base + '추가문자🔑xyz' : base
  const suffix = '0427'
  const context = await browser.newContext({
    baseURL,
    hasTouch: mobile,
    viewport: mobile
      ? { width: 390, height: 840 }
      : { width: 1320, height: 940 },
  })
  const page = await context.newPage()
  page.setDefaultTimeout(9000)
  const issues = []
  let id,
    headers,
    watch = false,
    local = false
  page.on('request', (r) => {
    if (!watch) return
    const sent = r.url() + (r.postData() ?? '')
    if (
      [
        note,
        file,
        prefix,
        prefix + suffix,
        Buffer.from(note).toString('base64').slice(0, -4),
      ].some((v) => sent.includes(v))
    )
      issues.push('private request')
    if (local && r.url().endsWith('/api/find'))
      issues.push('server search during local search')
  })
  page.on('pageerror', (e) => issues.push(e.name))
  const click = async (s) =>
    mobile ? page.locator(s).tap() : page.locator(s).click()
  const digits = async (s) => {
    for (const n of s) await click('.vault-pad [data-digit="' + n + '"]')
  }
  const pin = async (s = suffix, typed = prefix) => {
    await page.fill('.vault-pad input', typed)
    await digits(s)
    await click('.vault-pad .primary')
  }
  const shot = async (locator, what) => {
    if (evidence)
      await page
        .locator(locator)
        .screenshot({ path: evidence + '-' + what + '.png' })
  }
  try {
    await page.goto('/')
    await page.fill('[name=name]', owner[0])
    await page.fill('[name=password]', owner[1])
    await click('#signin button')
    await page.waitForSelector('#library')
    if (language === 'en') {
      await page.evaluate(() => (localStorage.wikigentLanguage = 'en'))
      await page.reload()
      await page.waitForSelector('#library')
    }
    headers = {
      Authorization:
        'Bearer ' + (await page.evaluate(() => localStorage.wikigent)),
    }
    watch = true
    await click('#library .create')
    await page.fill('#new-title', name)
    await click('.encrypt-toggle')
    await click('#create-page')
    const field = page.locator('.vault-pad input')
    const submit = page.locator('.vault-pad .primary')
    await expect(field).toHaveAccessibleName(
      language === 'en' ? 'Type at least 10 characters' : '10자 이상 입력',
    )
    await shot('.vault-pad', 'setup')
    await field.fill(base + suffix)
    await expect(submit).toBeDisabled()
    // Count normalized characters, not UTF-16 units or decomposed Hangul.
    await field.fill((base.slice(0, 8) + '🔑').normalize('NFD'))
    await digits(suffix)
    await expect(submit).toBeDisabled()
    await field.fill(base)
    await expect(submit).toBeEnabled()
    await field.fill(base + '길게'.repeat(16))
    await expect(submit).toBeEnabled()
    await expect(page.locator('.vault-keys [data-digit="5"]')).toBeDisabled()
    await field.fill(prefix)
    await click('.vault-pad .primary')
    await pin('0027')
    await expect(page.locator('.vault-error')).not.toBeEmpty()
    await pin()
    await pin()
    await page.waitForSelector('#actions .mode')
    await click('#actions .mode')
    await page.fill('#source', '# ' + note + '\n\n- [x] done\n')
    await page.waitForURL('**/d/*')
    id = page.url().split('/').at(-1)
    await click('#actions .mode')
    const picker = page.waitForEvent('filechooser')
    await click(
      '#tools [title="' + (language === 'en' ? 'Image' : '이미지') + '"]',
    )
    await (
      await picker
    ).setFiles({
      name: file,
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      ),
    })
    await expect(page.locator('.media-block img')).toHaveAttribute(
      'src',
      /^blob:/,
    )
    await click('#actions .primary')
    await page.waitForSelector('.wikigent-md[contenteditable=false]')
    await click('.tag-add')
    await page.fill('#modal input', '#회의 #기획 #회의')
    await click('#modal .primary')
    await expect(page.locator('#tagBar .tag')).toHaveCount(2)
    await click('#searchAll')
    local = true
    const input = page.locator('.search-box input')
    const scope = page.locator('[data-scope=local]')
    const hint = page.locator('#search-hint')
    await expect(scope).toHaveText(
      language === 'en' ? 'Current page' : '현재 페이지',
    )
    await expect(scope).toHaveAttribute('aria-pressed', 'true')
    await expect(hint).toContainText(
      language === 'en' ? 'only this unlocked page' : '잠금을 푼 이 페이지만',
    )
    await expect(page.locator('.search-box .tags')).toBeHidden()
    for (const term of ['#기획', owner[0]]) {
      await input.fill(term)
      await expect(page.locator('.search-box [aria-live=polite]')).toHaveText(
        language === 'en' ? 'No results' : '검색 결과가 없습니다',
      )
      await expect(scope).toHaveAttribute('aria-pressed', 'true')
    }
    await input.fill(note)
    await expect(page.locator('.result')).toHaveCount(1)
    await expect(page.locator('.result-path')).toContainText('index.md')
    await shot('.search-box', 'page')
    await click('.result')
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            CSS.highlights
              ?.get('wikigent-search')
              ?.values()
              .next()
              .value.toString() ?? getSelection().toString(),
        ),
      )
      .toBe(note)
    await click('#searchAll')
    await input.fill(note)
    await click('[data-scope=all]')
    await expect(input).toHaveValue('')
    await expect(page.locator('.result')).toHaveCount(0)
    await expect(hint).toContainText(
      language === 'en' ? 'even when unlocked' : '잠금을 풀어도',
    )
    local = false
    await input.fill(name)
    await expect(page.locator('.result').filter({ hasText: name })).toHaveCount(
      1,
    )
    await expect(page.locator('.result-path')).toHaveCount(0)
    await expect(page.locator('.search-box')).not.toContainText(note)
    await click('#close')
    await page.reload()
    await page.waitForSelector('.vault-pad')
    await expect(page.locator('#surface')).toBeEmpty()
    await shot('.vault-pad', 'unlock')
    if (mobile) await pin(suffix, base)
    else await pin('9427')
    await expect(page.locator('.vault-error')).not.toBeEmpty()
    await expect(page.locator('#surface')).toBeEmpty()
    await pin()
    await expect(page.locator('.wikigent-md h1')).toHaveText(note)
    await expect
      .poll(() =>
        page.locator('.media-block img').evaluate((i) => i.naturalWidth),
      )
      .toBe(1)
    assert(
      !(
        await page.evaluate(() =>
          JSON.stringify([localStorage, sessionStorage]),
        )
      ).includes(prefix),
    )
    const metadata = await (
      await page.request.get('/api/docs/' + id, { headers })
    ).json()
    assert.equal(metadata.kind, 'sealed')
    assert.deepEqual(metadata.files, [])
    assert(!JSON.stringify(metadata).includes(note))
    const route = '/api/vault/' + id
    const env = await (await page.request.get(route, { headers })).json()
    assert(env.index && env.wrapped)
    for (const text of [prefix, note, file])
      assert(!JSON.stringify(env).includes(text))
    if (checkMcp) await checkMcp(id, { name, note, file })
    await click(
      '#actions [title="' +
        (language === 'en' ? 'Lock again' : '다시 잠그기') +
        '"]',
    )
    await page.waitForSelector('#library')
    await expect(page.locator('#source')).toHaveValue('')
    await expect(page.locator('#surface')).toBeEmpty()
    await page.fill('#finder input', name)
    await expect(page.locator('#list .page-row')).toHaveCount(1)
    await click('#searchAll')
    await expect(scope).toHaveCount(0)
    await page.fill('.search-box input', '#기획 #회의')
    await expect(page.locator('.result').filter({ hasText: name })).toHaveCount(
      1,
    )
    await page.fill('.search-box input', '#회의록')
    await expect(page.locator('.result').filter({ hasText: name })).toHaveCount(
      0,
    )
    await page.fill('.search-box input', name)
    await expect(page.locator('.result').filter({ hasText: name })).toHaveCount(
      1,
    )
    await shot('.search-box', 'search')
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true)
    assert.deepEqual(issues, [])
    console.log(
      'PASS',
      mobile ? 'touch' : 'desktop',
      language,
      'encryption, autosave, image, lock, reopen, local search, tags, title, no plaintext requests',
    )
  } finally {
    try {
      if (headers) {
        const list = await (
          await page.request.get('/api/docs', { headers })
        ).json()
        const found = list.find(
          (d) =>
            d.title === name && d.owner === owner[0] && (!id || id === d.id),
        )
        if (found) {
          assert(
            (
              await page.request.delete('/api/docs/' + found.id, {
                headers,
                data: { revision: found.revision },
              })
            ).ok(),
          )
        }
        await page.request.post('/api/logout', { headers, data: {} })
      }
    } finally {
      await context.close()
    }
  }
}
