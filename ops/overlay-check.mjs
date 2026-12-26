import { expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'

// Exercise a diagram and a real inline attachment in a GFM table, including touch.
export async function checkOverlays(
  p,
  { user, password, evidence, touch = false },
) {
  const errors = []
  p.on('pageerror', (e) => errors.push(e.name))
  await p.setViewportSize(
    touch ? { width: 375, height: 812 } : { width: 1340, height: 960 },
  )
  await p.goto('/')
  await p.fill('[name=name]', user)
  await p.fill('[name=password]', password)
  await p.click('#signin button')
  await p.waitForSelector('#library')
  const headers = {
    Authorization: 'Bearer ' + (await p.evaluate(() => localStorage.wikigent)),
  }
  const title = '편집 도구 점검 · ' + randomUUID().slice(0, 6)
  const md =
    '검토할 내용\n\n| 화면 | 상태 |\n| --- | --- |\n| ![스크린샷](shot.svg) | 검토 중 |\n| 도움말 | 완료 |\n\n검토 절차\n\n~~~mermaid\nflowchart LR\n A[시작] --> B[완료]\n~~~\n\n다음 문단입니다.\n\n~~~math\nx^2+y^2\n~~~\n\n마지막 문단'
  const file = (path, text) => ({
    path,
    base64: Buffer.from(text).toString('base64'),
  })
  const shot =
    '<svg xmlns="http://www.w3.org/2000/svg" width="410" height="114" viewBox="0 0 410 114"><rect width="410" height="114" fill="#e0f3ee"/><rect x="16" y="14" width="378" height="86" fill="white" rx="8"/><circle cx="50" cy="57" r="15" fill="#008764"/><path d="M43 57l5 5 9-11" fill="none" stroke="white" stroke-width="3"/><text x="80" y="54" fill="#184837" font-family="sans-serif" font-size="18" font-weight="bold">Wikigent</text><text x="80" y="76" fill="#42675b" font-family="sans-serif" font-size="14">Release checklist</text></svg>'
  const result = await p.request.post('/api/docs', {
    headers,
    data: {
      kind: 'md',
      title,
      entry: 'page.md',
      files: [file('page.md', md), file('shot.svg', shot)],
    },
  })
  expect(result.ok()).toBeTruthy()
  const { id } = await result.json()
  const path = '/api/docs/' + id
  try {
    await p.goto('/d/' + id)
    await p.click('#actions [title=편집]')
    const ed = p.locator('.wikigent-md')
    const table = ed.locator('.milkdown-table-block')
    const cell = ed.locator('td').nth(1)
    const media = ed.locator('td .media-block')
    const image = media.locator('img')
    const diagram = ed.locator('.block').first()
    const formula = ed.locator('.block').last()
    const tap = async (loc) => (touch ? loc.tap() : loc.click())
    const visit = async (loc) => (touch ? loc.tap() : loc.hover())
    const tools = ed.locator('#tableTools:visible,.object-tools:visible')
    const geometry = () =>
      ed.evaluate((root) =>
        [
          ...root.querySelectorAll(
            'table.children,td .media-block img,.block,.block iframe,:scope>p',
          ),
        ].map((n) => {
          const rect = n.getBoundingClientRect()
          return [
            Math.round(rect.y + scrollY),
            Math.round(rect.height),
            Math.round(rect.width),
          ]
        }),
      )
    const snap = async (name) => {
      if (evidence)
        await p
          .locator('#document')
          .screenshot({ path: evidence + '-' + name + '.png', scale: 'css' })
    }
    await expect.poll(() => image.evaluate((n) => n.naturalWidth)).toBe(410)
    await expect(diagram.frameLocator('iframe').locator('svg')).toBeVisible()
    await expect(formula.locator('.katex')).toBeVisible()
    await p.evaluate(() => document.fonts.ready)
    await expect(tools).toHaveCount(0)
    const before = await geometry()
    expect(
      await table.evaluate((t) => getComputedStyle(t, '::before').content),
    ).toBe('none')
    expect(
      await table.evaluate((t) =>
        Math.abs(
          t.getBoundingClientRect().top -
            t.querySelector('table.children').getBoundingClientRect().top,
        ),
      ),
    ).toBeLessThan(3)
    const extraHeight = await image.evaluate(
      (img) => img.closest('p').offsetHeight - img.offsetHeight,
    )
    expect(extraHeight).toBeLessThanOrEqual(1)
    await snap('idle')
    await tap(cell)
    await expect(table.locator('#tableTools')).toBeVisible()
    await expect(tools).toHaveCount(1)
    expect(await geometry()).toEqual(before)
    await snap('table')
    await visit(image)
    await expect(media.locator('.object-tools')).toBeVisible()
    await expect(tools).toHaveCount(1)
    await expect(table.locator('#tableTools')).toBeHidden()
    expect(await geometry()).toEqual(before)
    await snap('image')
    await p.keyboard.press('Escape')
    await expect(tools).toHaveCount(0)
    await visit(diagram.locator('.embed-preview'))
    await expect(diagram.locator('.style-diagram')).toBeVisible()
    await expect(tools).toHaveCount(1)
    expect(await geometry()).toEqual(before)
    await snap('diagram')
    await tap(ed.locator(':scope > p').last())
    await expect(tools).toHaveCount(0)
    await visit(formula.locator('.embed-preview'))
    await expect(formula.locator('.object-tools')).toBeVisible()
    if (touch) await tap(ed.locator(':scope > p').first())
    else await p.mouse.move(2, 2)
    await expect(tools).toHaveCount(0)
    expect(await geometry()).toEqual(before)
    expect(errors).toEqual([])
    await p.click('#actions [title=원문]')
    await expect(p.locator('#source')).toHaveValue(/shot\.svg/)
    expect(await p.inputValue('#source')).not.toMatch(
      /셀을 눌러|코드 편집|object-tools|tableTools/,
    )
  } finally {
    const latest = await (await p.request.get(path, { headers })).json()
    expect(latest.title).toBe(title)
    expect(
      (
        await p.request.delete(path, {
          headers,
          data: { revision: latest.revision },
        })
      ).ok(),
    ).toBeTruthy()
    await p.request.post('/api/logout', { headers, data: {} })
  }
}
