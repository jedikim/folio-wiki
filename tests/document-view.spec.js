import { test, expect } from '@playwright/test'

const parentTitle = '제품 디자인 가이드 · 자료와 인터랙티브 미디어 활용 방법 '
  .repeat(5)
  .trim()
const pageTitle = '16 · 모델, 스킬과 코드 규모'
async function session(p, language = 'ko') {
  await p.goto('/')
  const res = await p.request.post('/api/login', {
    data: { name: 'admin', password: 'test-only-12345' },
  })
  const { token } = await res.json()
  await p.evaluate(
    ([t, l]) => {
      localStorage.wikigent = t
      localStorage.wikigentLanguage = l
    },
    [token, language],
  )
  return async (kind, title, source, parent) => {
    const entry = kind === 'html' ? 'index.html' : 'index.md'
    const data = { kind, title, parent }
    if (kind !== 'board')
      Object.assign(data, {
        entry,
        files: [
          { path: entry, base64: Buffer.from(source).toString('base64') },
        ],
      })
    const created = await p.request.post('/api/docs', {
      headers: { Authorization: 'Bearer ' + token },
      data,
    })
    expect(created.ok()).toBeTruthy()
    return (await created.json()).id
  }
}
const press = async (p) => p.locator('#fullView').click()
async function widthCheck(p) {
  await expect
    .poll(
      () =>
        p.evaluate(() => {
          const problems = []
          for (const selector of [
            '#mast',
            '#top',
            '#relations',
            '#format',
            '#tools',
            'html',
          ]) {
            const node = document.querySelector(selector)
            if (node.scrollWidth > node.clientWidth + 1)
              problems.push([selector, node.scrollWidth, node.clientWidth])
          }
          const items = [...document.querySelectorAll('#top button')].filter(
            (b) => b.offsetWidth,
          )
          for (const b of items) {
            const box = b.getBoundingClientRect()
            const hit = document.elementFromPoint(
              box.x + box.width / 2,
              box.y + box.height / 2,
            )
            if (
              box.width < 29 ||
              box.left < 0 ||
              box.right > innerWidth + 1 ||
              !b.contains(hit)
            )
              problems.push([
                b.title,
                box.width,
                box.left,
                box.right,
                hit?.className,
              ])
          }
          return problems
        }),
      { timeout: 2200 },
    )
    .toEqual([])
}
async function shot(p, key) {
  if (process.env.VIEW_SHOTS)
    await p.screenshot({ path: process.env.VIEW_SHOTS + '-' + key + '.png' })
}
async function expanded(p) {
  await expect(p.locator('#fullView')).toHaveAttribute('aria-pressed', 'true')
  await expect(p.locator('#side')).toBeHidden()
  await expect(p.locator('#relations')).toBeHidden()
  await expect(p.locator('#searchAll')).toBeHidden()
  await widthCheck(p)
}
test('reading tools fit the header, with a long parent title, comments and many children', async ({
  page: p,
}) => {
  test.setTimeout(65000)
  const add = await session(p, 'en')
  const parent = await add('md', parentTitle, 'Summary')
  const id = await add(
    'md',
    pageTitle,
    '## 검토할 항목\n\n아키텍처와 문서 구성을 함께 확인합니다.\n\n| 구분 | 내용 |\n| --- | --- |\n| 항목 | 세부 내용 |',
    parent,
  )
  await p.goto('/d/' + id)
  await expect(p.locator('#top #relations .review-comments')).toBeVisible()
  await expect(p.locator('#relations .related-page')).toHaveAttribute(
    'title',
    parentTitle,
  )
  for (const width of [
    1868, 1635, 1440, 1366, 1280, 1178, 1100, 1024, 900, 851, 850, 768, 560,
    494, 430, 390, 375, 360, 320,
  ]) {
    await p.setViewportSize({ width, height: 790 })
    if ([1868, 1280, 390, 320].includes(width))
      await shot(p, 'reading-' + width)
    await widthCheck(p)
  }
  await p.click('.review-comments')
  await expect(p.locator('.review-panel')).toBeVisible()
  await expect
    .poll(() =>
      p.evaluate(
        () =>
          document.querySelector('.review-panel').getBoundingClientRect().top >=
          document.querySelector('#top').getBoundingClientRect().bottom - 1,
      ),
    )
    .toBeTruthy()
  await p.click('.review-panel [title="Close"]')
  await p.setViewportSize({ width: 1550, height: 850 })
  await p.click('#menu')
  await press(p)
  await expanded(p)
  await expect
    .poll(() =>
      p.locator('.wikigent-md').evaluate((n) => n.clientWidth / innerWidth),
    )
    .toBeGreaterThan(0.9)
  await shot(p, 'full-md')
  await press(p)
  await expect(p.locator('#workspace')).toHaveClass(/compact/)
  await expect(p.locator('#relations')).toBeVisible()
  await p.click('#relations .related-page')
  await p.waitForURL('**/d/' + parent)
  for (let i = 0; i < 6; i++) await add('md', parentTitle + i, 'topic', parent)
  await p.reload()
  await p.click('#relations .related-page')
  await expect(p.locator('#body .related-page')).toHaveCount(7)
  await p.locator('#body .related-page').filter({ hasText: pageTitle }).click()
  await p.waitForURL('**/d/' + id)
})
test('full view preserves Markdown editor, source and saved text with no native fullscreen', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 1280, height: 800 })
  const add = await session(p)
  const id = await add('md', pageTitle, '본문')
  await p.goto('/d/' + id)
  await p.evaluate(() =>
    Object.defineProperty(document, 'fullscreenEnabled', { value: false }),
  )
  await p.click('#actions .primary')
  const ed = p.locator('.wikigent-md[contenteditable=true]')
  await ed.fill('첫 번째 편집')
  await shot(p, 'edit')
  await p.keyboard.press('End')
  await press(p)
  await expanded(p)
  await p.keyboard.insertText(' 저장할 글')
  await expect(ed).toHaveText('첫 번째 편집 저장할 글')
  await p.keyboard.press('Escape')
  await expect(p.locator('#fullView')).toHaveAttribute('aria-pressed', 'false')
  await expect(p.locator('#side')).toBeVisible()
  await expect
    .poll(() =>
      p
        .locator('#format')
        .evaluate(
          (n) => n.clientWidth - document.querySelector('#desk').clientWidth,
        ),
    )
    .toBe(0)
  await p.setViewportSize({ width: 375, height: 800 })
  await widthCheck(p)
  await p.click('#actions .mode')
  await press(p)
  await expanded(p)
  await expect(p.locator('#source')).toHaveValue(/저장할 글/)
  await p.click('#actions .primary')
  await expect(p.locator('.wikigent-md[contenteditable=false]')).toHaveText(
    '첫 번째 편집 저장할 글',
  )
  await press(p)
  await p.reload()
  await expect(p.locator('.wikigent-md')).toHaveText('첫 번째 편집 저장할 글')
})
for (const kind of ['html', 'board'])
  test(
    kind +
      ' fills the viewport, keeps the original frame and restores the sidebar',
    async ({ page: p }) => {
      test.setTimeout(50000)
      const add = await session(p)
      const id = await add(
        kind,
        kind === 'html' ? 'HTML 예제' : '디자인 캔버스',
        '<style>body{padding:36px;background:#eaf6f1;color:#173c33;font:16px sans-serif}</style><h1>프로젝트 문서</h1><input><button>저장</button>',
      )
      await p.goto('/d/' + id)
      const sel = kind === 'html' ? '#preview' : '.board-page .board-frame'
      const frame = p.frameLocator(sel)
      if (kind === 'html') await frame.locator('input').fill('편집 중')
      else {
        await frame.locator('canvas.interactive').waitFor()
        await p.waitForSelector('[data-state=saved]')
      }
      const node = p.locator(sel)
      await node.evaluate((n) => (n.dataset.testFrame = 'original'))
      await press(p)
      await expanded(p)
      const fits = async () => {
        await expect
          .poll(() =>
            node.evaluate((n) => {
              const r = n.getBoundingClientRect()
              return Math.max(
                Math.abs(r.left),
                Math.abs(r.right - innerWidth),
                Math.abs(r.bottom - innerHeight),
                r.top - 47,
              )
            }),
          )
          .toBeLessThan(2)
      }
      await fits()
      await shot(p, kind)
      await p.setViewportSize({ width: 375, height: 800 })
      await fits()
      await widthCheck(p)
      await shot(p, kind + '-mobile')
      await press(p)
      await expect(node).toHaveAttribute('data-test-frame', 'original')
      if (kind === 'html')
        await expect(frame.locator('input')).toHaveValue('편집 중')
      else
        await expect(p.locator('.board-state')).toHaveAttribute(
          'data-state',
          'saved',
        )
      await widthCheck(p)
      await p.setViewportSize({ width: 1340, height: 800 })
      await expect(p.locator('#side')).toBeVisible()
      await p.click('#crumb')
      await expect(p.locator('#fullView')).toBeHidden()
    },
  )

test('a public page expands and exits without showing author tools', async ({
  page: p,
  browserName,
}) => {
  const add = await session(p, 'en')
  const id = await add('md', 'Shared page', 'Published text')
  const token = await p.evaluate(() => localStorage.wikigent)
  const data = await (
    await p.request.post('/api/docs/' + id + '/share', {
      headers: { Authorization: 'Bearer ' + token },
      data: { revision: 1, enabled: true },
    })
  ).json()
  await p.evaluate(() => localStorage.removeItem('wikigent'))
  await p.goto('/s/' + data.share)
  await expect(p.locator('.wikigent-md')).toHaveText('Published text')
  await expect(p.locator('#actions button, #relations button')).toHaveCount(0)
  await widthCheck(p)
  await press(p)
  await expanded(p)
  await expect(p.locator('#fullView')).toHaveAttribute(
    'aria-label',
    'Exit full screen',
  )
  if (
    browserName === 'chromium' &&
    (await p.evaluate(() => document.fullscreenEnabled))
  ) {
    await expect
      .poll(() =>
        p.evaluate(
          () => document.fullscreenElement === document.documentElement,
        ),
      )
      .toBeTruthy()
    await p.evaluate(() => document.exitFullscreen())
  } else await press(p)
  await expect(p.locator('#fullView')).toHaveAttribute('aria-pressed', 'false')
  await expect(p.locator('#side')).toBeHidden()
  await expect(p.locator('#actions button, #relations button')).toHaveCount(0)
})
