import { test, expect } from '@playwright/test'
import { readFileSync, readdirSync } from 'node:fs'

const messages = JSON.parse(readFileSync('src/translations.json', 'utf8'))

test('Korean, English and Japanese cover the UI, placeholders and API errors', () => {
  const missing = new Set()
  for (const [key, pair] of Object.entries(messages)) {
    expect(pair).toHaveLength(2)
    for (const text of pair) {
      if (
        !text.trim() ||
        /[가-힣]/.test(text) ||
        (key.match(/\{n\}/g) || []).length !==
          (text.match(/\{n\}/g) || []).length
      )
        missing.add(key)
    }
  }
  const files = [
    ...readdirSync('src')
      .filter((f) => f.endsWith('.js'))
      .map((f) => 'src/' + f),
    ...readdirSync('ai')
      .filter((f) => f.endsWith('.mjs'))
      .map((f) => 'ai/' + f),
    'src/pages/index.astro',
    'server.mjs',
    'boards.mjs',
    'review.mjs',
    'ops/backup.mjs',
  ]
  for (const file of files) {
    const text = readFileSync(file, 'utf8')
    const pattern = file.endsWith('.js')
      ? /\bt\(\s*'([^'\n]*[가-힣][^'\n]*)'/g
      : file.endsWith('.astro')
        ? /(?:>|(?:title|aria-label|placeholder)=")([^"<>\n]*[가-힣][^"<>\n]*)/g
        : /'([^'\n]*[가-힣][^'\n]*)'/g
    for (const [, key] of text.matchAll(pattern))
      if (
        !Object.hasOwn(messages, key.replaceAll('\\n', '\n').trim()) &&
        !Object.hasOwn(messages, key)
      )
        missing.add(file + ' ' + key)
  }
  expect([...missing]).toEqual([])
})

for (const [i, language] of ['ko', 'en', 'ja'].entries()) {
  test('end-to-end labels and user text · ' + language, async ({ page: p }) => {
    const label = (key) => (i === 0 ? key : messages[key][i - 1])
    const clean = async (selector) => {
      if (language === 'ko') return
      const texts = await p
        .locator(selector)
        .evaluate((el) =>
          [
            el.innerText.replace(/^한국어$/gm, ''),
            ...Array.from(
              el.querySelectorAll('[title],[aria-label],[placeholder]'),
            ).flatMap((node) => [
              node.title,
              node.getAttribute('aria-label'),
              node.getAttribute('placeholder'),
            ]),
          ].join(' '),
        )
      expect(texts).not.toMatch(/[가-힣]/)
    }
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.goto('/')
    if (i) await p.selectOption('#login select', language)
    await expect(p.locator('#signin button')).toHaveText(label('로그인'))
    await expect(p.locator('html')).toHaveAttribute('lang', language)
    await clean('#login')
    await p.fill('[name=name]', 'admin')
    await p.fill('[name=password]', 'test-only-12345')
    await p.click('#signin button')
    await expect(p.locator('#section-title')).toHaveText(label('전체 문서'))
    for (const [action, title] of [
      ['.ai-settings', 'Gemini 설정'],
      ['.s3-settings', 'S3 자동 백업'],
    ]) {
      if (!(await p.locator('#settings').isVisible())) await p.click('#menu')
      await p.click('#settings')
      await expect(p.locator(action)).toContainText(label(title))
      await clean('#modal')
      await p.click(action)
      await expect(p.locator('#modal h2')).toHaveText(label(title))
      await p.locator('#modal input').first().waitFor({ state: 'attached' })
      await clean('#modal')
      await p.click('#close')
    }
    if (await p.locator('#shade').isVisible())
      await p
        .locator('#shade')
        .click({ position: { x: p.viewportSize().width - 8, y: 30 } })
    await p.click('#searchAll')
    await expect(p.locator('.ai-launch')).toHaveText(label('AI 검색'))
    await p.click('.ai-launch')
    await expect(p.locator('#modal h2')).toHaveText(label('AI 검색 및 질문'))
    await clean('#modal')
    await p.click('#close')
    await p.click('#library .create')
    await clean('#modal')
    await p.fill('#new-title', 'Locale ' + language)
    await p.click('#create-page')
    const editor = p.locator('.wikigent-md')
    await editor.fill('제목 · 保存 · Search')
    await p.click('#actions [title="' + label('저장') + '"]')
    await expect(
      p.locator('#actions [title="' + label('편집') + '"]'),
    ).toBeVisible()
    await p.reload()
    await expect(p.locator('.wikigent-md')).toContainText(
      '제목 · 保存 · Search',
    )
    await expect(p.locator('html')).toHaveAttribute('lang', language)
    expect(errors).toEqual([])
  })
}
