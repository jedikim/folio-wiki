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
  p.locator('.wikigent-md tr').nth(row).locator('th,td').nth(col)
const matrix = (p) =>
  p
    .locator('.wikigent-md tr')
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
  await p.fill('#new-title', '편집기 확인')
  await p.click('#create-page')
  if (text) {
    await p.click('#actions [title=원문]')
    await p.fill('#source', text)
    await p.click('#actions [title="화면 편집"]')
  }
  await p.waitForSelector('.wikigent-md')
}
const save = async (p) => {
  await p.click('#actions [title=저장]')
  await p.waitForSelector('#actions [title=편집]')
  await p.reload()
  await p.waitForSelector('.wikigent-md[contenteditable=false]')
  await expect(p.locator('#tableTools')).toHaveCount(0)
}
const align = async (p) => {
  const metrics = await p
    .locator('.wikigent-md li[data-checked]')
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
  const boxes = p.locator('.wikigent-md input[type=checkbox]')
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
  await expect(p.locator('.wikigent-md tr')).toHaveCount(3)
  await expect(p.locator('.wikigent-md th')).toHaveCount(3)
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
  await expect(p.locator('.wikigent-md tr')).toHaveCount(4)
  await p.click('#tools [title="실행 취소"]')
  expect(await matrix(p)).toEqual(expanded)
  await p.click('#tools [title="다시 실행"]')
  await expect(p.locator('.wikigent-md tr')).toHaveCount(4)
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
  await expect(p.locator('.wikigent-md th')).toHaveCount(3)
  await save(p)
  expect(await matrix(p)).toEqual(orig)
  await p.click('#actions [title=편집]')
  await cells(p, 0, 1).click()
  p.once('dialog', (d) => d.dismiss())
  await act(p, 'deleteTable').click()
  expect(await matrix(p)).toEqual(orig)
  p.once('dialog', (d) => d.accept())
  await act(p, 'deleteTable').click()
  await expect(p.locator('.wikigent-md table.children')).toHaveCount(0)
  await expect(p.locator('#tableTools')).toBeHidden()
  await p.click('#tools [title="실행 취소"]')
  expect(await matrix(p)).toEqual(orig)
  await p.click('#tools [title="다시 실행"]')
  await save(p)
  await expect(p.locator('.wikigent-md table.children')).toHaveCount(0)
  await expect(p.locator('.wikigent-md')).toContainText(
    '다음 회의는 금요일입니다.',
  )
  await expect(p.locator('.wikigent-md input[type=checkbox]')).toHaveCount(4)
})

test('slash table, tab growth and last cell guards', async ({ page: p }) => {
  await start(p)
  await p.locator('.wikigent-md').pressSequentially('/table')
  await p.click('.milkdown-slash-menu [data-index]:has-text("표")')
  await p.locator('td').last().click()
  await p.keyboard.press('Tab')
  await p.keyboard.insertText('새 줄')
  await expect(p.locator('.wikigent-md tr')).toHaveCount(4)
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
    await expect(p.locator('.wikigent-md th')).toHaveCount(6)
    await expect(cells(p, 2, 0)).toHaveText('모바일')
    expect(
      await p
        .locator('.table-wrapper')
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
  const tables = p.locator('.wikigent-md table.children')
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
  await expect(p.locator('.wikigent-md ul:not([data-type]) li > p')).toHaveText(
    ['첫 줄', '둘째 줄'],
  )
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
  await p.locator('.wikigent-md input[type=checkbox]').last().check()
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
  await expect(
    p.locator('.wikigent-md input[type=checkbox]').last(),
  ).toBeChecked()
  await expect(p.locator('.wikigent-md')).toContainText(
    'Review the shared link',
  )
  await align(p)
})

test('a checklist at the very start can be clicked without moving the mouse first', async ({
  page: p,
}) => {
  await start(
    p,
    '- [ ] 확인 항목\n- [x] 준비 완료\n\n| 작업 | 담당 |\n| --- | --- |\n| 설계 | 지민 |',
  )
  const first = p.locator('.wikigent-md input[type=checkbox]').first()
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
  await expect(first).toBeEnabled()
  expect(await hitTarget()).toBe(true)
  await first.uncheck()
  await p.locator('.wikigent-md li > div > p').first().hover()
  const handle = p.locator(
    '.milkdown-block-handle[data-show=true] .operation-item:last-child',
  )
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

test('tools follow the selected table far down the page, never the global toolbar', async ({
  page: p,
}) => {
  await start(p, fixture + '\n\n' + '긴 문서 본문\n\n'.repeat(18) + fixture)
  const table = p.locator('.milkdown-table-block').last()
  await table.locator('td').nth(1).click()
  await expect(table.locator('#tableTools')).toBeVisible()
  await expect(p.locator('#format #tableTools')).toHaveCount(0)
  const gap = await table.evaluate(
    (node) =>
      node.querySelector('table.children').getBoundingClientRect().top -
      node.querySelector('#tableTools').getBoundingClientRect().bottom,
  )
  expect(Math.abs(gap)).toBeLessThan(4)
  await act(p, 'addColumnAfter').click()
  await expect(table.locator('th')).toHaveCount(4)
  await p.locator('.wikigent-md > p').last().click()
  await expect(p.locator('#tableTools')).toBeHidden()
})

test('tall Mermaid and source fit the page, wheel scrolls the document, wide graphs resize', async ({
  page: p,
}) => {
  const graph =
    'flowchart TD\n' +
    Array.from(
      { length: 50 },
      (_, i) => 'N' + i + '[Step ' + i + ']-->N' + (i + 1),
    ).join('\n')
  await start(
    p,
    '## 개요\n\n~~~mermaid\n' +
      graph +
      '\n~~~\n\n~~~mermaid\nflowchart LR\nA-->B-->C-->D-->E-->F-->G-->H-->I\n~~~\n\n끝',
  )
  const blocks = p.locator('.wikigent-md .block')
  const tall = blocks.first()
  const frame = tall.frameLocator('iframe')
  const svg = frame.locator('#preview > svg')
  await expect(svg).toBeVisible()
  await expect
    .poll(() => svg.evaluate((s) => s.getBoundingClientRect().height))
    .toBeGreaterThan(4000)
  const fit = async (block) => {
    const body = block.frameLocator('iframe').locator('#preview')
    await expect(body.locator('> svg')).toBeVisible()
    await expect
      .poll(() =>
        body.evaluate((e) => {
          const r = e.querySelector('svg').getBoundingClientRect()
          return Math.max(
            Math.abs(r.height - innerHeight),
            r.width - innerWidth,
            document.documentElement.scrollHeight - innerHeight,
            document.documentElement.scrollWidth - innerWidth,
          )
        }),
      )
      .toBeLessThan(2)
  }
  await fit(tall)
  await p.evaluate(() => scrollTo(0, 700))
  const bounds = await tall.locator('iframe').boundingBox()
  await p.mouse.move(bounds.x + bounds.width / 2, 400)
  await p.mouse.wheel(0, 430)
  await expect.poll(() => p.evaluate(() => scrollY)).toBeGreaterThan(820)
  await tall.locator('[title="코드 편집"]').click()
  const code = tall.locator('pre')
  await expect(code).toBeVisible()
  const cursor = p.locator('.prosemirror-virtual-cursor')
  await expect(cursor).toBeInViewport()
  expect((await cursor.boundingBox()).y).toBeGreaterThan(
    await p
      .locator('#format')
      .evaluate((el) => el.getBoundingClientRect().bottom),
  )
  expect(
    await code.evaluate(
      (e) =>
        e.clientHeight >= e.scrollHeight - 1 &&
        e.scrollWidth <= e.clientWidth + 1,
    ),
  ).toBe(true)
  await tall.locator('[title="코드 숨기기"]').click()
  await p.setViewportSize({ width: 375, height: 770 })
  await fit(blocks.last())
  await blocks.last().locator('.embed-preview').click()
  await blocks.last().locator('[title="크게 보기"]').click()
  const expanded = p.frameLocator('dialog iframe').locator('#preview > svg')
  await expect(expanded).toBeVisible()
  const width = () => expanded.evaluate((e) => e.getBoundingClientRect().width)
  const original = await width()
  await p.locator('dialog [title=확대]').click()
  await expect.poll(width).toBeGreaterThan(original * 1.4)
  await p.locator('dialog [title="화면에 맞춤"]').click()
  await expect.poll(width).toBeCloseTo(original, 0)
  await p.click('#close')
  await fit(tall)
  await save(p)
  await expect(p.locator('.object-tools')).toHaveCount(0)
  await fit(blocks.first())
  await fit(blocks.last())
})

test('edit and undo fenced embeds without losing other code or Markdown', async ({
  page: p,
}) => {
  await start(
    p,
    '~~~mermaid\nflowchart LR\nA-->B\n~~~\n\n~~~math\nx^2 + y^2\n~~~\n\n~~~custom\npreserve this\n~~~\n\n끝',
  )
  const blocks = p.locator('.wikigent-md .block')
  const diagram = blocks.first(),
    math = blocks.nth(1)
  await expect(math.locator('.katex')).toBeVisible()
  await diagram.locator('.embed-preview').hover()
  await diagram.locator('[title="코드 편집"]').click()
  await diagram.locator('code').click()
  await p.keyboard.press('Control+End')
  await diagram.locator('code').evaluate((e) => {
    const sel = getSelection()
    sel.collapse(e.firstChild, e.textContent.length)
  })
  await p.keyboard.insertText('-->Finish')
  await expect(
    diagram.frameLocator('iframe').locator('#preview > svg'),
  ).toContainText('Finish')
  await diagram.locator('[title="코드 숨기기"]').click()
  await math.locator('.embed-preview').hover()
  await math.locator('[title="블록 삭제"]').click()
  await expect(p.locator('.katex')).toHaveCount(0)
  await p.click('#tools [title="실행 취소"]')
  await expect(math.locator('.katex')).toBeVisible()
  await p.click('#actions [title=원문]')
  await expect(p.locator('#source')).toHaveValue(/A-->B-->Finish/)
  await expect(p.locator('#source')).toHaveValue(
    /~~~custom\npreserve this\n~~~/,
  )
  await p.click('#actions [title="화면 편집"]')
  await save(p)
  await expect(
    diagram.frameLocator('iframe').locator('#preview > svg'),
  ).toContainText('Finish')
  await expect(math.locator('.katex')).toBeVisible()
  await expect(blocks.last().locator('code')).toHaveText('preserve this')
})

test('checklist tool, native selection formatting and slash equation insert', async ({
  page: p,
}) => {
  await start(p)
  await p.click('#tools [title="체크리스트"]')
  await p.keyboard.insertText('아침 회의')
  await expect(p.locator('li[data-checked]')).toHaveText('아침 회의')
  await p.locator('li[data-checked] input').check()
  await p.locator('li[data-checked] p').dblclick({ position: { x: 6, y: 12 } })
  const bar = p.locator('.milkdown-toolbar')
  await expect(bar).toBeVisible()
  await bar.locator('[data-toolbar-item="bold"]').click()
  await expect(p.locator('strong')).toContainText('아침')
  await p.locator('li[data-checked] p').click()
  await p.keyboard.press('End')
  await p.keyboard.press('Enter')
  await p.keyboard.press('Enter')
  await p.keyboard.type('/math')
  await p
    .locator('.milkdown-slash-menu [data-index]')
    .filter({ hasText: '수식' })
    .click()
  await expect(p.locator('.katex')).toBeVisible()
  await save(p)
  await expect(p.locator('strong')).toContainText('아침')
  await expect(p.locator('li[data-checked] input').first()).toBeChecked()
  await expect(p.locator('.katex')).toBeVisible()
})
test('consecutive mobile insertions keep the caret outside collapsed code and in the first table cell', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 375, height: 800 })
  await start(p)
  await p.click('#tools [title=삽입]')
  await p.click('dialog [title=Mermaid]')
  await p.keyboard.insertText('그림 아래 설명')
  await p.click('#tools [title=삽입]')
  await p.click('dialog [title=수식]')
  await p.click('#tools [title=표]')
  await p.keyboard.insertText('열 이름')
  await expect(cells(p, 0, 0)).toHaveText('열 이름')
  await expect(p.locator('.wikigent-md > p').first()).toHaveText(
    '그림 아래 설명',
  )
  await save(p)
  await expect(cells(p, 0, 0)).toHaveText('열 이름')
  await expect(p.locator('.katex')).toBeVisible()
  await expect(
    p.frameLocator('iframe[title=Mermaid]').locator('#preview > svg'),
  ).toBeVisible()
})

test('Mermaid caret is painted above the code at the actual click and arrow positions', async ({
  page: p,
}) => {
  await start(
    p,
    '검토 절차\n\n~~~mermaid\nflowchart LR\n  A[시작] --> B[완료]\n~~~\n\n다음 단계',
  )
  const block = p.locator('.wikigent-md .block')
  const code = block.locator('pre code')
  await block.frameLocator('iframe').locator('svg').first().waitFor()
  await block.locator('.embed-preview').hover()
  await block.locator('[title="코드 편집"]').click()
  const paintedAt = async (offset) => {
    await expect
      .poll(() =>
        code.evaluate((c, expected) => {
          const s = getSelection()
          if (
            !s?.isCollapsed ||
            !c.contains(s.anchorNode) ||
            s.anchorOffset !== expected
          )
            return 'wrong selection'
          const caret = c
            .closest('.wikigent-md')
            .querySelector('.prosemirror-virtual-cursor')
          if (!caret || !c.closest('.ProseMirror-focused')) return 'unfocused'
          const box = caret.getBoundingClientRect()
          const r = s.getRangeAt(0).getBoundingClientRect()
          if (
            box.height < 10 ||
            (r.height &&
              (Math.abs(r.left - box.left) > 2 ||
                Math.abs(r.top - box.top) > 2))
          )
            return 'misplaced'
          // A cursor can have the right coordinates and still be under an opaque block.
          const css = caret.style.pointerEvents
          caret.style.pointerEvents = 'auto'
          try {
            return document.elementFromPoint(
              box.x + 1,
              box.y + box.height / 2,
            ) === caret
              ? 'visible'
              : 'covered'
          } finally {
            caret.style.pointerEvents = css
          }
        }, offset),
      )
      .toBe('visible')
  }
  await paintedAt(0)
  const index = 'flowchart LR\n  A[시작] --> B['.length
  const location = await code.evaluate((c, i) => {
    const r = document.createRange()
    r.setStart(c.firstChild, i)
    r.setEnd(c.firstChild, i + 1)
    const b = r.getBoundingClientRect()
    return { x: b.left + b.width / 4, y: b.top + b.height / 2 }
  }, index)
  await p.mouse.click(location.x, location.y)
  await paintedAt(index)
  await p.keyboard.press('ArrowRight')
  await paintedAt(index + 1)
  await p.keyboard.press('ArrowLeft')
  await p.keyboard.insertText('검토 ')
  await paintedAt(index + 3)
  await expect(block.frameLocator('iframe').locator('svg')).toContainText(
    '검토 완료',
  )
  await save(p)
  await expect(block.frameLocator('iframe').locator('svg')).toContainText(
    '검토 완료',
  )
})

test('clicking outside Mermaid or math closes just the source and preserves the destination caret', async ({
  page: p,
}) => {
  await start(
    p,
    '~~~mermaid\nflowchart LR\nA-->B\n~~~\n\n아래 문장\n\n~~~math\nx^2\n~~~\n\n~~~custom\nplain\n~~~',
  )
  const blocks = p.locator('.wikigent-md .block')
  const diagram = blocks.first(),
    math = blocks.nth(1)
  const edit = async (block) => {
    await block.locator('.embed-preview').hover()
    await block.locator('[title="코드 편집"]').click()
    await expect(block.locator('pre')).toBeVisible()
  }
  await expect(diagram.frameLocator('iframe').locator('svg')).toBeVisible()
  await edit(diagram)
  await diagram.locator('pre code').click()
  await expect(diagram.locator('pre')).toBeVisible()
  await diagram.locator('.style-diagram').click()
  await p.click('#close')
  await expect(diagram.locator('pre')).toBeVisible()
  await diagram
    .locator('code')
    .evaluate((e) =>
      getSelection().collapse(e.firstChild, e.textContent.length),
    )
  await p.keyboard.insertText('-->Final')
  const line = p.locator('.wikigent-md p').filter({ hasText: '아래' })
  await line.click()
  await expect(diagram.locator('pre')).toBeHidden()
  await p.keyboard.insertText('입력')
  await expect(line).toContainText('입력')
  await expect(diagram.frameLocator('iframe').locator('svg')).toContainText(
    'Final',
  )
  await edit(math)
  await p.keyboard.insertText('2+')
  await edit(diagram)
  await expect(math.locator('pre')).toBeHidden()
  await p.click('#title')
  await expect(diagram.locator('pre')).toBeHidden()
  await expect(blocks.last().locator('pre')).toBeVisible()
  await save(p)
  await expect(diagram.locator('code')).toHaveText(/A-->B-->Final/)
  await expect(math.locator('code')).toHaveText('2+x^2')
})

test('code language search, syntax colors, editing and Markdown round trip', async ({
  page: p,
}) => {
  await start(p, '')
  await p.click('#tools [title="코드 블록"]')
  const languages = p.locator('.code-languages button')
  await expect(languages).toHaveCount(261)
  await p.fill('dialog input', 'py')
  await p.keyboard.press('Enter')
  const code = p.locator('.wikigent-md .block code').first()
  const example = 'def hello(name):\n    return "안녕 " + name'
  await p.keyboard.insertText(example)
  await expect(code).toHaveAttribute('data-language', 'python')
  await expect(code.locator('.code-token').first()).toBeVisible()
  await expect(code).toHaveText(example)
  await code.hover()
  await p.click('.object-tools [title="언어"]')
  await p.fill('dialog input', 'ts')
  await p.click('dialog [data-language=typescript]')
  await expect(code).toHaveAttribute('data-language', 'typescript')
  await p.click('#actions [title=원문]')
  await expect(p.locator('#source')).toHaveValue(/typescript\s+def hello/)
  const cases = {
    js: 'const a = 1;',
    typescript: 'let n: number = 2;',
    py: 'print("Hi")',
    java: 'class Test {}',
    cpp: 'int main() {}',
    cs: 'public class Test {}',
    go: 'package main',
    rs: 'fn main() {}',
    kt: 'val x = 1',
    swift: 'let a = 10',
    bash: 'echo "hi"',
    sql: 'SELECT 1 FROM items;',
    html: '<script>window.bad=true</script>',
    css: '.test{color:red}',
    json: '{"x":true}',
    yml: 'a: 1',
    dockerfile: 'FROM node:24',
    php: '<?php echo 2;',
    ruby: 'def hi; end',
    tsx: 'const el = <a/>;',
    vue: '<template><p>Hello</p></template>',
    verse: 'x : int = 1',
  }
  const text = Object.entries(cases)
    .map(([name, value]) => '~~~' + name + '\n' + value + '\n~~~')
    .join('\n\n')
  await p.fill('#source', text)
  await p.click('#actions [title="화면 편집"]')
  await expect(code.locator('.code-token').first()).toBeVisible()
  await save(p)
  for (const [lang, value] of Object.entries(cases)) {
    const block = p.locator('code[data-language="' + lang + '"]')
    await expect(block).toHaveText(value)
    await expect(block.locator('.code-token').first(), lang).toBeVisible()
  }
  expect(await p.evaluate(() => window.bad)).toBeUndefined()
})
