import { test, expect } from '@playwright/test'

const fixture = `## 할 일

- [x] 화면 설계안 확정
- [ ] 모바일 화면에서 두 줄로 길게 이어지는 문장과 체크박스가 어떻게 보이는지 살펴보기
  - [ ] 공유 링크 다시 열어 보기
- [ ] 배포 공지 작성

## 작업 현황

| 작업 | 담당 | 상태 |
| --- | --- | --- |
| 화면 설계 | 지민 | 완료 |
| 모바일 확인 | 수현 | 진행 중 |

다음 회의는 금요일입니다.`
const act = (p, action) =>
  p.locator('#tableTools [data-action="' + action + '"]')
const cells = (p, row, col) =>
  p.locator('.tiptap tr').nth(row).locator('th,td').nth(col)
const matrix = (p) =>
  p
    .locator('.tiptap tr')
    .evaluateAll((rows) =>
      rows.map((r) => [...r.cells].map((c) => c.textContent)),
    )
const start = async (p, text) => {
  p.on('pageerror', (e) => {
    throw e
  })
  await p.goto('/')
  await p.fill('[name=name]', 'admin')
  await p.fill('[name=password]', 'test-only-12345')
  await p.click('#signin button')
  await p.click('#library .create')
  await p.fill('dialog input', '편집기 확인')
  await p.click('dialog [title=Markdown]')
  if (text) {
    await p.click('#actions [title=원문]')
    await p.fill('#source', text)
    await p.click('#actions [title="화면 편집"]')
  }
  await p.waitForSelector('.tiptap')
}
const save = async (p) => {
  await p.click('#actions [title=저장]')
  await p.waitForSelector('#actions [title=편집]')
  await p.reload()
  await p.waitForSelector('.tiptap[contenteditable=false]')
  await expect(p.locator('#tableTools')).toHaveCount(0)
}
const align = async (p) => {
  const metrics = await p
    .locator('.tiptap li[data-checked]')
    .evaluateAll((items) =>
      items.map((li) => {
        const check = li.querySelector('input').getBoundingClientRect()
        const r = document.createRange()
        r.selectNodeContents(li.querySelector('p'))
        const line = r.getClientRects()[0]
        return {
          delta: Math.abs(
            line.y + line.height / 2 - check.y - check.height / 2,
          ),
          gap: line.left - check.right,
          lines: r.getClientRects().length,
        }
      }),
    )
  expect(metrics).toHaveLength(4)
  for (const { delta, gap } of metrics) {
    expect(delta).toBeLessThan(3)
    expect(gap).toBeGreaterThan(2)
    expect(gap).toBeLessThan(20)
  }
  if (p.viewportSize().width < 400) expect(metrics[1].lines).toBeGreaterThan(1)
  expect(
    await cells(p, 0, 0).evaluate((e) => e.getBoundingClientRect().height),
  ).toBeLessThan(55)
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
    p.viewportSize().width,
  )
}
test('checklist aligns with first line in edit/read, nested, multiline and checked', async ({
  page: p,
}) => {
  await start(p, fixture)
  await align(p)
  await p.setViewportSize({ width: 375, height: 800 })
  await align(p)
  const boxes = p.locator('.tiptap input[type=checkbox]')
  await boxes.nth(1).click()
  await expect(boxes.nth(1)).toBeChecked()
  await align(p)
  await save(p)
  await expect(boxes.nth(1)).toBeChecked()
  await expect(boxes.nth(2)).not.toBeChecked()
  await expect(p.locator('li li')).toHaveCount(1)
  await align(p)
  await p.setViewportSize({ width: 1250, height: 850 })
  await align(p)
  await p.click('#actions [title=편집]')
  await boxes.first().click()
  await save(p)
  await expect(boxes.first()).not.toBeChecked()
  await align(p)
})

test('insert a table, edit on all four sides, remove row and column, undo and reload', async ({
  page: p,
}) => {
  await start(p)
  await p.click('#tools [title=표]')
  await expect(p.locator('.tiptap tr')).toHaveCount(3)
  await expect(p.locator('.tiptap th')).toHaveCount(3)
  for (const item of [
    '과목',
    '월',
    '화',
    '국어',
    'A1',
    'B1',
    '수학',
    'A2',
    'B2',
  ]) {
    await p.keyboard.insertText(item)
    if (item !== 'B2') await p.keyboard.press('Tab')
  }
  const orig = [
    ['과목', '월', '화'],
    ['국어', 'A1', 'B1'],
    ['수학', 'A2', 'B2'],
  ]
  expect(await matrix(p)).toEqual(orig)
  await cells(p, 1, 1).click()
  await act(p, 'addRowBefore').click()
  await p.keyboard.insertText('위')
  await cells(p, 2, 1).click()
  await act(p, 'addRowAfter').click()
  await p.keyboard.insertText('아래')
  await cells(p, 2, 1).click()
  await act(p, 'addColumnBefore').click()
  await p.keyboard.insertText('왼쪽')
  await cells(p, 2, 2).click()
  await act(p, 'addColumnAfter').click()
  await p.keyboard.insertText('오른쪽')
  const expanded = [
    ['과목', '', '월', '', '화'],
    ['', '', '위', '', ''],
    ['국어', '왼쪽', 'A1', '오른쪽', 'B1'],
    ['', '', '아래', '', ''],
    ['수학', '', 'A2', '', 'B2'],
  ]
  expect(await matrix(p)).toEqual(expanded)
  await save(p)
  expect(await matrix(p)).toEqual(expanded)
  await p.click('#actions [title=편집]')
  await cells(p, 1, 2).click()
  await act(p, 'deleteRow').click()
  await expect(p.locator('.tiptap tr')).toHaveCount(4)
  await p.click('#tools [title="실행 취소"]')
  expect(await matrix(p)).toEqual(expanded)
  await p.click('#tools [title="다시 실행"]')
  await expect(p.locator('.tiptap tr')).toHaveCount(4)
  await cells(p, 2, 2).click()
  await act(p, 'deleteRow').click()
  for (const i of [3, 1]) {
    await cells(p, 1, i).click()
    await act(p, 'deleteColumn').click()
  }
  expect(await matrix(p)).toEqual(orig)
  await save(p)
  expect(await matrix(p)).toEqual(orig)
})

test('Markdown header round trip and deleting the entire table with undo', async ({
  page: p,
}) => {
  await start(p, fixture)
  const orig = await matrix(p)
  await cells(p, 0, 0).click()
  await act(p, 'addRowBefore').click()
  await p.keyboard.insertText('새 머리글')
  await expect(p.locator('th')).toHaveCount(3)
  await save(p)
  expect(await matrix(p)).toEqual([['새 머리글', '', ''], ...orig])
  await p.click('#actions [title=편집]')
  await cells(p, 0, 0).click()
  await act(p, 'deleteRow').click()
  await expect(p.locator('.tiptap th')).toHaveCount(3)
  await save(p)
  expect(await matrix(p)).toEqual(orig)
  await p.click('#actions [title=편집]')
  await cells(p, 0, 1).click()
  p.once('dialog', (d) => d.dismiss())
  await act(p, 'deleteTable').click()
  expect(await matrix(p)).toEqual(orig)
  p.once('dialog', (d) => d.accept())
  await act(p, 'deleteTable').click()
  await expect(p.locator('.tiptap table')).toHaveCount(0)
  await expect(p.locator('#tableTools')).toBeHidden()
  await p.click('#tools [title="실행 취소"]')
  expect(await matrix(p)).toEqual(orig)
  await p.click('#tools [title="다시 실행"]')
  await save(p)
  await expect(p.locator('.tiptap table')).toHaveCount(0)
  await expect(p.locator('.tiptap')).toContainText('다음 회의는 금요일입니다.')
  await expect(p.locator('.tiptap input[type=checkbox]')).toHaveCount(4)
})

test('slash table, tab growth and last cell guards', async ({ page: p }) => {
  await start(p)
  await p.locator('.tiptap').pressSequentially('/table')
  await p.click('#slash [title=표]')
  await p.locator('td').last().click()
  await p.keyboard.press('Tab')
  await p.keyboard.insertText('새 줄')
  await expect(p.locator('.tiptap tr')).toHaveCount(4)
  await expect(cells(p, 3, 0)).toHaveText('새 줄')
  await cells(p, 0, 0).click()
  await p.keyboard.insertText('남길 값')
  for (const i of [3, 2, 1]) {
    await cells(p, i, 0).click()
    await act(p, 'deleteRow').click()
  }
  await expect(act(p, 'deleteRow')).toBeDisabled()
  for (const j of [2, 1]) {
    await cells(p, 0, j).click()
    await act(p, 'deleteColumn').click()
  }
  await expect(act(p, 'deleteColumn')).toBeDisabled()
  await save(p)
  expect(await matrix(p)).toEqual([['남길 값']])
})
test.describe('touch', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 812 } })
  test('touch row/column controls stay visible while a wide table scrolls', async ({
    page: p,
  }) => {
    await start(p, fixture)
    await cells(p, 1, 0).tap()
    await act(p, 'addRowAfter').tap()
    await p.keyboard.insertText('모바일')
    for (let i = 0; i < 3; i++) await act(p, 'addColumnAfter').tap()
    await expect(p.locator('.tiptap th')).toHaveCount(6)
    await expect(cells(p, 2, 0)).toHaveText('모바일')
    expect(
      await p
        .locator('.tableWrapper')
        .evaluate((e) => e.scrollWidth > e.clientWidth),
    ).toBe(true)
    expect(
      await p
        .locator('#tableTools')
        .evaluate((e) => e.scrollWidth <= e.clientWidth),
    ).toBe(true)
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
      375,
    )
    await cells(p, 2, 3).tap()
    await act(p, 'deleteColumn').tap()
    await cells(p, 1, 0).tap()
    await act(p, 'deleteRow').tap()
    await save(p)
    expect(await matrix(p)).toEqual([
      ['작업', '', '', '담당', '상태'],
      ['모바일', '', '', '', ''],
      ['모바일 확인', '', '', '수현', '진행 중'],
    ])
  })
})

test('editing the second table leaves the first and adjacent lists intact across source mode', async ({
  page: p,
}) => {
  await start(
    p,
    fixture +
      '\n\n- 첫 줄\n- 둘째 줄\n\n| 이름 | 소속 |\n| --- | --- |\n| 지우 | 개발 |',
  )
  const tables = p.locator('.tiptap table')
  await expect(tables).toHaveCount(2)
  const first = await tables.first().innerText()
  await tables.nth(1).locator('td').last().click()
  await act(p, 'addColumnBefore').click()
  await p.keyboard.insertText('문서 | 검색')
  await act(p, 'addRowAfter').click()
  await p.keyboard.insertText('예정')
  await p.click('#actions [title=원문]')
  await expect(p.locator('#tableTools')).toHaveCount(0)
  await expect(p.locator('#source')).toHaveValue(/문서 \\\| 검색/)
  await p.click('#actions [title="화면 편집"]')
  await expect(tables).toHaveCount(2)
  await expect(p.locator('#tableTools')).toHaveCount(1)
  await save(p)
  expect(await tables.first().innerText()).toBe(first)
  await expect(tables.last().locator('td')).toHaveText([
    '지우',
    '문서 | 검색',
    '개발',
    '',
    '예정',
    '',
  ])
  await expect(p.locator('.tiptap ul:not([data-type]) li > p')).toHaveText([
    '첫 줄',
    '둘째 줄',
  ])
})

test('English checklist and table actions work on a narrow screen and reopen in Korean', async ({
  page: p,
}) => {
  const text = fixture
    .replace('화면 설계안 확정', 'Confirm designs')
    .replace(
      '모바일 화면에서 두 줄로 길게 이어지는 문장과 체크박스가 어떻게 보이는지 살펴보기',
      'A longer checklist item should wrap without moving the checkbox away from the first line.',
    )
    .replace('공유 링크 다시 열어 보기', 'Review the shared link')
    .replace('배포 공지 작성', 'Write release notes')
    .replace('모바일 확인', 'Mobile')
    .replace('작업 | 담당 | 상태', 'Task | Owner | Status')
  await start(p, text)
  await save(p)
  await p.selectOption('#side select', 'en')
  await p.click('#actions [title="Edit"]')
  await cells(p, 1, 1).click()
  await expect(p.locator('#tableTools button')).toHaveText([
    'Row above',
    'Row below',
    'Delete row',
    'Column left',
    'Column right',
    'Delete column',
    'Delete table',
  ])
  for (const width of [320, 375, 768, 1024, 1280]) {
    await p.setViewportSize({ width, height: 864 })
    await align(p)
    expect(
      await p
        .locator('#tableTools')
        .evaluate((el) =>
          [el, ...el.children].every((b) => b.scrollWidth <= b.clientWidth + 1),
        ),
    ).toBe(true)
  }
  await p.locator('.tiptap input[type=checkbox]').last().check()
  await cells(p, 1, 0).click()
  await p.click('#tableTools [title="Row below"]')
  await p.keyboard.insertText('QA 점검')
  await p.click('#tableTools [title="Column right"]')
  await p.keyboard.insertText('Ready')
  await p.click('#actions [title="Save"]')
  await p.waitForSelector('#actions [title="Edit"]')
  await p.reload()
  await p.waitForSelector('#actions [title="Edit"]')
  await expect(cells(p, 2, 1)).toHaveText('Ready')
  await p.selectOption('#side select', 'ko')
  await p.waitForSelector('#actions [title="편집"]')
  await expect(cells(p, 2, 0)).toHaveText('QA 점검')
  await expect(p.locator('.tiptap input[type=checkbox]').last()).toBeChecked()
  await expect(p.locator('.tiptap')).toContainText('Review the shared link')
  await align(p)
})

test('a checklist at the very start can be clicked without moving the mouse first', async ({
  page: p,
}) => {
  await start(
    p,
    '- [ ] 확인 항목\n- [x] 준비 완료\n\n| 작업 | 담당 |\n| --- | --- |\n| 설계 | 지민 |',
  )
  const first = p.locator('.tiptap input[type=checkbox]').first()
  const hitTarget = () =>
    first.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return (
        document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el
      )
    })
  expect(await hitTarget()).toBe(true)
  await first.check()
  await expect(first).toBeChecked()
  await save(p)
  await p.click('#actions [title=편집]')
  expect(await hitTarget()).toBe(true)
  await first.uncheck()
  await p.locator('.tiptap li > div > p').first().hover()
  const handle = p.locator('.drag-block')
  await expect(handle).toBeVisible()
  await expect
    .poll(async () => {
      const h = await handle.boundingBox(),
        box = await first.boundingBox()
      return h.x + h.width <= box.x
    })
    .toBe(true)
  expect(await hitTarget()).toBe(true)
  await save(p)
  await expect(first).not.toBeChecked()
})
