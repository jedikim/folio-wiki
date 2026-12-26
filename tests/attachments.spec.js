import { test, expect } from '@playwright/test'
import { player } from '../src/players'
const youtube = 'https://youtu.be/M7lc1UVf-VE?t=1m7s'
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+iJ2QAAAAASUVORK5CYII=',
  'base64',
)
const example =
  '| 이름 | 자료 |\n|---|---|\n| | |\n| 앞 | |\n\n- 첫째\n  - [x] 검토\n  - [ ] 확인\n\n1. 번호'
async function begin(p) {
  await p.route(
    /^https:\/\/(www.youtube-nocookie.com|player.vimeo.com)\//,
    (r) => r.fulfill({ body: 'player', contentType: 'text/html' }),
  )
  p.on('pageerror', (e) => {
    throw e
  })
  await p.goto('/')
  await p.fill('[name=name]', 'admin')
  await p.fill('[name=password]', 'test-only-12345')
  await p.click('#signin button')
  await p.click('#library .create')
  await p.click('#create-page')
  await p.click('#actions .mode')
  await p.fill('#source', example)
  await p.click('#actions .mode')
  const ed = p.locator('.wikigent-md')
  await ed.waitFor()
  return ed
}
async function slash(p, target, command, click = false) {
  await target.click()
  await p.keyboard.press('End')
  const prefix = await target.textContent()
  await p.keyboard.type((prefix ? ' ' : '') + '/' + command)
  const choice = p.locator('.list-commands [data-command="' + command + '"]')
  await expect(choice).toBeVisible()
  await expect(p.locator('.milkdown-slash-menu:visible')).toHaveCount(1)
  if (click) await choice.click()
  else await p.keyboard.press('Enter')
}
async function save(p) {
  await p.click('#actions [title=저장]')
  await p.waitForSelector('#actions [title=편집]')
  await p.reload()
  await p.waitForSelector('.wikigent-md[contenteditable=false]')
}
test('allowlisted provider URLs and start times', () => {
  expect(player(youtube).src).toMatch(/M7lc1UVf-VE\?playsinline=1&start=67$/)
  for (const [url, provider] of [
    ['https://www.youtube.com/watch?v=M7lc1UVf-VE', 'YouTube'],
    ['https://www.youtube.com/shorts/M7lc1UVf-VE', 'YouTube'],
    ['https://vimeo.com/76979871', 'Vimeo'],
    ['https://www.loom.com/share/' + 'a'.repeat(32), 'Loom'],
    ['https://soundcloud.com/speaker/episode', 'SoundCloud'],
    ['https://open.spotify.com/track/' + 'Z'.repeat(22), 'Spotify'],
  ])
    expect(player(url)?.name).toBe(provider)
  for (const url of [
    'https://www.youtube.com.evil.invalid/watch?v=M7lc1UVf-VE',
    'javascript:alert(1)',
    'https://user:pass@youtu.be/M7lc1UVf-VE',
    'https://youtu.be/bad',
    'https://example.com',
  ])
    expect(player(url)).toBeFalsy()
})
test('cell diagrams, image, attachment and player stay inline in Markdown after reload', async ({
  page: p,
}) => {
  test.setTimeout(60000)
  const ed = await begin(p)
  const cells = ed.locator('td p')
  await slash(p, cells.nth(0), 'mermaid')
  const diagram = ed.locator('td .cell-block')
  await expect(diagram).toBeVisible()
  await diagram.click()
  await diagram.locator('[title="코드 편집"]').click()
  await p.fill('#body textarea', 'flowchart LR\n A[시작] -->|성공| B[도착]')
  await p.click('#body .primary')
  await expect(
    ed.frameLocator('td .embed-preview iframe').locator('svg'),
  ).toContainText('도착')
  const photo = p.waitForEvent('filechooser')
  await slash(p, cells.nth(1), 'image', true)
  await (
    await photo
  ).setFiles({ name: 'image.png', mimeType: 'image/png', buffer: png })
  await expect(ed.locator('td img[src]')).toBeVisible()
  const upload = p.waitForEvent('filechooser')
  await slash(p, cells.nth(2), 'file')
  await (
    await upload
  ).setFiles({
    name: '성적 표.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('alpha,beta'),
  })
  await expect(ed.locator('td .file-chip')).toContainText('성적 표.csv')
  await slash(p, cells.nth(3), 'embed', true)
  await p.fill('#body input[type=url]', youtube)
  await p.click('#body .primary')
  await expect(ed.locator('td .web-player')).toHaveCount(1)
  await p.click('#actions .mode')
  await expect(p.locator('#source')).toBeVisible()
  const md = await p.inputValue('#source')
  expect(md).toContain('wikigent-block-mermaid')
  expect(md).toContain('[성적 표.csv](attachments/')
  expect(md).toContain('wikigent-player')
  await p.click('#actions .mode')
  await save(p)
  await expect(ed.locator('td')).toHaveCount(4)
  await expect(ed.locator('td img[src]')).toHaveCount(1)
  await expect(
    ed.frameLocator('td .embed-preview iframe').locator('svg'),
  ).toContainText('도착')
  await expect(ed.locator('td .file-chip')).toContainText('성적 표.csv')
  await expect(ed.locator('td .load-player')).toHaveCount(0)
  await expect(ed.locator('td .web-player iframe')).toHaveAttribute(
    'src',
    player(youtube).src,
  )
})
test('nested checklist and ordered list slash, paste URL, header links and draw.io', async ({
  page: p,
}) => {
  test.setTimeout(60000)
  const ed = await begin(p)
  await slash(p, ed.locator('th p').first(), 'link')
  await p.click('#body [title="외부 링크"]')
  await p.fill('#body input[type=url]', 'https://example.org/guide')
  await p.click('#body .primary')
  await expect(ed.locator('th a')).toHaveAttribute(
    'href',
    'https://example.org/guide',
  )
  await slash(p, ed.locator('li[data-checked] p').first(), 'embed')
  await p.fill('#body input[type=url]', youtube)
  await p.click('#body .primary')
  await slash(p, ed.locator('ol p').first(), 'mermaid')
  await ed.locator('li[data-checked] p').last().click()
  await p.keyboard.press('End')
  await p.keyboard.type(' ')
  await ed.evaluate((node) => {
    const data = new DataTransfer()
    data.setData('text/plain', 'https://vimeo.com/76979871')
    node.dispatchEvent(
      new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }),
    )
  })
  await expect(ed.locator('li .web-player')).toHaveCount(2)
  await slash(p, ed.locator('td p').first(), 'drawio')
  const frame = p.frameLocator('dialog iframe')
  await frame.locator('.geDiagramContainer').waitFor({ timeout: 16000 })
  if (
    await frame
      .locator('.geSidebarContainer')
      .first()
      .evaluate((n) => n.clientWidth === 0)
  ) {
    await frame.getByRole('button', { name: /^보기 \(/ }).click()
    await frame.getByRole('menuitem', { name: /^도형 / }).click()
  }
  await frame.locator('.geSidebar .geItem').first().click({ timeout: 12000 })
  await p.click('button[title="다이어그램 저장"]')
  const drawing = ed.locator('td img[alt="draw.io"]')
  await expect(drawing).toBeVisible()
  const destination = ed.locator('td').nth(1)
  await drawing.dragTo(destination, { steps: 12 })
  await expect(destination.locator('img[alt="draw.io"]')).toBeVisible()
  await save(p)
  await expect(destination.locator('img[alt="draw.io"]')).toBeVisible()
  await expect(ed.locator('img[alt="draw.io"]')).toHaveCount(1)
  await expect(ed.locator('li[data-checked=true] .web-player')).toContainText(
    'YouTube',
  )
  await expect(ed.locator('li[data-checked=false] .web-player')).toContainText(
    'Vimeo',
  )
  await expect(ed.locator('ol li .embed-preview')).toBeVisible()
  await expect(ed.locator('th a')).toHaveAttribute(
    'href',
    'https://example.org/guide',
  )
})
function pdfBytes(key) {
  let body = '%PDF-1.4\n'
  const op = 'BT /F1 16 Tf 30 700 Td (' + key + ') Tj ET'
  const page =
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 640 850] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>',
    page,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + op.length + ' >>\nstream\n' + op + '\nendstream',
    page,
  ]
  const offsets = []
  for (const [i, s] of objects.entries()) {
    offsets.push(body.length)
    body += i + 1 + ' 0 obj\n' + s + '\nendobj\n'
  }
  const start = body.length
  body +=
    'xref\n0 7\n0000000000 65535 f \n' +
    offsets.map((v) => String(v).padStart(10, '0') + ' 00000 n \n').join('') +
    'trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n' +
    start +
    '\n%%EOF\n'
  return Buffer.from(body)
}
test('PDF viewer from checklist, Sources and file search, replacement invalidates old text', async ({
  page: p,
}) => {
  const ed = await begin(p)
  const chooser = p.waitForEvent('filechooser')
  await slash(p, ed.locator('li[data-checked] p').first(), 'file')
  await (
    await chooser
  ).setFiles({
    name: 'notes.pdf',
    mimeType: 'application/pdf',
    buffer: pdfBytes('GreenTortoise214'),
  })
  await expect(ed.locator('li .file-chip')).toBeVisible()
  await ed
    .locator('li .file-chip')
    .dragTo(ed.locator('td').first(), { steps: 12 })
  await expect(ed.locator('td .file-chip')).toBeVisible()
  await expect(p.locator('.pdf-viewer')).toHaveCount(0)
  await ed
    .locator('td .move-media')
    .dragTo(ed.locator('li[data-checked] p').first(), { steps: 12 })
  await expect(ed.locator('li .file-chip')).toHaveCount(1)
  await save(p)
  const id = p.url().split('/').pop()
  const headers = {
    Authorization: 'Bearer ' + (await p.evaluate(() => localStorage.wikigent)),
  }
  const find = async (query) =>
    (await p.request.post('/api/find', { headers, data: { query } })).json()
  await expect.poll(() => find('GreenTortoise214')).toContain(id)
  await ed.locator('li .file-chip').click()
  const viewer = p.locator('.pdf-viewer')
  await expect(viewer.locator('canvas[data-page="1"]')).toBeVisible()
  await viewer.locator('[title="다음 페이지"]').click()
  await expect(viewer.locator('canvas[data-page="2"]')).toBeVisible()
  await viewer.locator('[title="확대"]').click()
  await viewer.locator('[title="이전 페이지"]').click()
  await expect(viewer.locator('canvas[data-page="1"]')).toBeVisible()
  expect(
    await viewer.evaluate((n) => n.scrollWidth <= n.clientWidth + 1),
  ).toBeTruthy()
  await viewer.locator('[title="닫기"]').click()
  await p.click('.sources-open')
  await p.click('.pdf-name')
  await expect(viewer.locator('canvas[data-page="1"]')).toBeVisible()
  await viewer.locator('[title="닫기"]').click()
  await p.click('#close')
  await p.click('#searchAll')
  await p.click('[data-scope=all]')
  await p.fill('#modal input[type=search]', 'GreenTortoise214')
  await p.click('.open-hit')
  await expect(viewer.locator('canvas[data-page="1"]')).toBeVisible()
  await viewer.locator('[title="닫기"]').click()
  await p.click('#close')
  const info = await (
    await p.request.get('/api/docs/' + id, { headers })
  ).json()
  const path = info.files.find((f) => f.path.endsWith('.pdf')).path
  const change = async (data) => {
    const r = await p.request.put('/api/docs/' + id, { headers, data })
    expect(r.ok()).toBeTruthy()
    return r.json()
  }
  const newer = await change({
    revision: info.revision,
    files: [{ path, base64: pdfBytes('LocalRabbit309').toString('base64') }],
  })
  expect(await find('GreenTortoise214')).not.toContain(id)
  await expect.poll(() => find('LocalRabbit309')).toContain(id)
  await change({ revision: newer.revision, remove: [path] })
  expect(await find('LocalRabbit309')).not.toContain(id)
})
test('empty task item, /video in cell and /embed in ordinary paragraph', async ({
  page: p,
}) => {
  const ed = await begin(p)
  await ed.locator('li[data-checked] p').first().click()
  await p.keyboard.press('End')
  await p.keyboard.press('Enter')
  await p.keyboard.type('/mermaid')
  await p.keyboard.press('Enter')
  await expect(ed.locator('li[data-checked] .embed-preview')).toHaveCount(1)
  const chooser = p.waitForEvent('filechooser')
  await slash(p, ed.locator('td p').first(), 'video')
  await (
    await chooser
  ).setFiles({
    name: 'clip.mp4',
    mimeType: 'video/mp4',
    buffer: Buffer.from('fixture'),
  })
  await expect(ed.locator('td video')).toHaveCount(1)
  await ed.locator(':scope > p').last().click()
  await p.keyboard.type('/embed')
  await p.locator('.milkdown-slash-menu:visible [data-index]').first().click()
  await p.fill('#body input[type=url]', youtube)
  await p.click('#body .primary')
  await save(p)
  await expect(ed.locator('td video')).toHaveCount(1)
  await expect(ed.locator('li[data-checked] .embed-preview')).toHaveCount(1)
  await expect(ed.locator(':scope > p .web-player')).toHaveCount(1)
})
