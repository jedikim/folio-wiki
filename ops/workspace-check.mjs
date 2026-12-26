import { expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'

// Exercise the actual editor, sandboxed SVG renderer and sidebar on a disposable subtree.
export async function checkWorkspace(p, { user, password, evidence }) {
  const errors = []
  p.on('pageerror', (e) => errors.push(e.name))
  await p.setViewportSize({ width: 1350, height: 884 })
  await p.goto('/')
  await expect(p.locator('#login .brand')).toHaveText('Wikigent')
  await expect(
    p.locator('link[rel="shortcut icon"][href="/favicon.svg?v=wikigent"]'),
  ).toHaveCount(1)
  await expect
    .poll(() => p.locator('#login .brand img').evaluate((n) => n.naturalWidth))
    .toBeGreaterThan(0)
  await p.fill('[name=name]', user)
  await p.fill('[name=password]', password)
  await p.click('#signin button')
  await p.waitForSelector('#library')
  const headers = {
    Authorization: 'Bearer ' + (await p.evaluate(() => localStorage.wikigent)),
  }
  const created = []
  const suffix = randomUUID().slice(0, 6)
  async function create(title, parent, text = '# ' + title) {
    const res = await p.request.post('/api/docs', {
      headers,
      data: {
        title,
        parent,
        kind: 'md',
        entry: 'index.md',
        files: [
          { path: 'index.md', base64: Buffer.from(text).toString('base64') },
        ],
      },
    })
    expect(res.ok()).toBeTruthy()
    const d = await res.json()
    created.push(d)
    return d.id
  }
  const link = (id) => p.locator('#tree-pages [data-page="' + id + '"]')
  const toggle = (id) => p.locator('#tree-pages [data-tree-fold="' + id + '"]')
  const frame = (i) => p.frameLocator('.embed-preview iframe').nth(i)
  const chart = (i) => frame(i).locator('#preview')
  const preview = p.frameLocator('.style-preview iframe').locator('#preview')
  const fence = '~~~mermaid\n'
  const source =
    '## 검토 프로세스\n\n' +
    fence +
    '---\ntitle: Release\nconfig:\n  flowchart:\n    curve: linear\n---\nflowchart LR\n A[초안] --> B{검토}\n B -->|승인| C[배포]\n B -->|수정| A\n~~~\n\n## 사용자 피드백\n\n' +
    fence +
    'flowchart LR\n A[고객] --> B[팀]\n~~~'
  try {
    const root = await create('Wikigent · ' + suffix)
    const middle = await create('서비스 기획', root)
    const sub = await create('사용자 경험', middle)
    const target = await create('출시 체크리스트', sub, source)
    const sibling = await create('회의록', root)
    await p.reload()
    await expect(p.locator('#side')).not.toContainText('최근 수정')
    await expect(p.locator('#side')).not.toContainText('문서 트리')
    await expect(link(target).locator('..')).toHaveAttribute('data-depth', '3')
    await p.click('#mine-tree-toggle')
    const mine = p.locator('#mine-tree-pages')
    await expect(
      mine.locator('[data-page="' + target + '"]').locator('..'),
    ).toHaveAttribute('data-depth', '3')
    await mine.locator('[data-tree-fold="' + middle + '"]').click()
    await expect(mine.locator('[data-page="' + target + '"]')).toHaveCount(0)
    await expect(p.locator('#tree-pages')).toBeHidden()
    await p.click('#tree-toggle')
    await expect(mine).toBeHidden()
    await expect(link(target)).toBeVisible()
    await p.click('#mine-tree-toggle')
    await expect(mine.locator('[data-page="' + target + '"]')).toHaveCount(0)
    await p.click('#tree-toggle')
    const x = async (id) => (await link(id).boundingBox()).x
    expect(await x(target)).toBeGreaterThan(await x(sub))
    await toggle(middle).click()
    await expect(link(target)).toHaveCount(0)
    await expect(link(sibling)).toBeVisible()
    await p.reload()
    await expect(toggle(middle)).toHaveAttribute('aria-expanded', 'false')
    await toggle(root).click()
    await toggle(root).click()
    await expect(link(target)).toHaveCount(0)
    await p.click('#tree-tools [title="모두 펼치기"]')
    await expect(link(target)).toBeVisible()
    await p.click('#tree-tools [title="모두 접기"]')
    await expect(link(sibling)).toHaveCount(0)
    await p.goto('/d/' + target)
    await expect(link(target)).toHaveAttribute('aria-current', 'page')
    await p.click('#tree-toggle')
    await expect(p.locator('#tree-pages')).toBeHidden()
    await p.click('#tree-toggle')
    await p.click('#menu')
    await expect(p.locator('#side')).toBeHidden()
    await p.click('#menu')
    await link(sibling).click()
    await expect(p.locator('#title')).toHaveValue('회의록')
    await link(target).click()
    await expect(chart(0).locator('svg')).toBeVisible()
    await expect(chart(1).locator('svg')).toBeVisible()
    if (evidence)
      await p
        .locator('#side')
        .screenshot({ scale: 'css', path: evidence + '-tree.png' })
    await p.click('#actions [title=편집]')
    await p.locator('.embed-preview').first().click()
    await p.locator('.style-diagram').first().click()
    await expect(preview.locator('svg')).toBeVisible()
    await p.click('[data-theme=forest]')
    await expect(preview).toHaveAttribute('data-theme', 'forest')
    await p.click('[data-theme=dark]')
    await expect(preview).toHaveAttribute('data-theme', 'dark')
    await p.click('[data-look=handDrawn]')
    await expect(
      preview.locator('svg .node[data-id="A"] path').first(),
    ).toHaveAttribute('d', /C.*C.*C/)
    // Confirm that even a wide diagram fits within the actual preview viewport.
    const viewport = await p
      .locator('.style-preview iframe')
      .evaluate((frame) => ({
        width: frame.clientWidth,
        height: frame.clientHeight,
      }))
    await expect
      .poll(() =>
        preview.locator('svg').evaluate((svg, box) => {
          const { left, top, right, bottom } = svg.getBoundingClientRect()
          return Math.max(-left, -top, right - box.width, bottom - box.height)
        }, viewport),
      )
      .toBeLessThanOrEqual(1)
    if (evidence)
      await p
        .locator('#modal')
        .screenshot({ scale: 'css', path: evidence + '-styles.png' })
    await p.click('#modal [title=적용]')
    await expect(chart(0)).toHaveAttribute('data-theme', 'dark')
    await expect(chart(1)).toHaveAttribute('data-theme', 'neutral')
    await p.click('#actions [title=원문]')
    await p.waitForSelector('#source')
    const raw = await p.inputValue('#source')
    expect(raw).toContain('title: Release')
    expect(raw).toContain('curve: linear')
    expect(raw).toContain('handDrawn: true')
    expect(raw.match(/theme: dark/g)).toHaveLength(1)
    await p.click('#actions [title=저장]')
    await p.waitForSelector('#actions [title=편집]')
    await p.reload()
    await expect(chart(0)).toHaveAttribute('data-theme', 'dark')
    await expect(chart(1)).toHaveAttribute('data-theme', 'neutral')
    await p.locator('.embed-preview').first().click()
    await expect(
      p.frameLocator('#modal iframe').locator('#preview'),
    ).toHaveAttribute('data-theme', 'dark')
    await p.click('#close')
    await p.selectOption('#side select', 'en')
    await p.waitForSelector('#tree-tools [title="Expand all"]')
    await p.setViewportSize({ width: 375, height: 800 })
    await p.click('#menu')
    await toggle(middle).click()
    await expect(link(target)).toHaveCount(0)
    await toggle(middle).click()
    await link(target).click()
    await expect(p.locator('#side')).toBeHidden()
    await expect(chart(0).locator('svg')).toBeVisible()
    const extra = await frame(0)
      .locator('html')
      .evaluate((n) => [
        n.scrollWidth - n.clientWidth,
        n.scrollHeight - innerHeight,
      ])
    expect(Math.max(...extra)).toBeLessThanOrEqual(1)
    await p.click('#actions [title=Edit]')
    await p.locator('.embed-preview').first().click()
    await p.locator('.style-diagram').first().click()
    await expect(p.locator('#modal [data-theme=dark]')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await p.click('[data-theme=default]')
    await expect(preview).toHaveAttribute('data-theme', 'default')
    await p.click('#close')
    await expect(chart(0)).toHaveAttribute('data-theme', 'dark')
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
      375,
    )
    expect(errors).toEqual([])
  } finally {
    for (const d of created.reverse()) {
      const path = '/api/docs/' + d.id
      const current = await (await p.request.get(path, { headers })).json()
      expect(current.title).toBe(d.title)
      expect(
        (
          await p.request.delete(path, {
            headers,
            data: { revision: current.revision },
          })
        ).ok(),
      ).toBeTruthy()
    }
    await p.request.post('/api/logout', { headers, data: {} })
  }
}
