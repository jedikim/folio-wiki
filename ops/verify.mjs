// Explicit live smoke test. Uses only synthetic data. Removes the temporary documents in finally.
import { chromium } from '@playwright/test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
const { ADMIN_USER, ADMIN_PASSWORD, WIKICREW_URL, WIKICREW_TOKEN } = process.env
assert(ADMIN_USER && ADMIN_PASSWORD && WIKICREW_URL && WIKICREW_TOKEN)
const client = new Client({ name: 'wikicrew-smoke', version: '1.0' })
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: ['mcp.mjs'],
    env: { WIKICREW_URL, WIKICREW_TOKEN },
  }),
)
const browser = await chromium.launch()
const page = await browser.newPage()
page.setDefaultTimeout(15000)
const title = 'WikiCrew smoke ' + randomUUID()
const created = []
async function call(name, args) {
  const r = await client.callTool({ name: 'wikicrew_' + name, arguments: args })
  if (r.isError)
    throw Error(name + ' failed: ' + r.content[0].text.slice(0, 80))
  return JSON.parse(r.content[0].text)
}
try {
  await page.goto(WIKICREW_URL)
  await page.fill('[name=name]', ADMIN_USER)
  await page.fill('[name=password]', ADMIN_PASSWORD)
  await page.click('#signin button')
  await page.waitForSelector('#library')
  console.log('HTTPS login passed')
  const sheet = await call('create', {
    title,
    kind: 'md',
    entry: 'index.md',
    files: [
      {
        path: 'index.md',
        text: '- [ ] 확인 항목\n- [x] 준비 완료\n\n| 작업 | 담당 |\n| --- | --- |\n| 설계 | 지민 |\n| 검토 | 수현 |',
      },
    ],
  })
  created.push(sheet.id)
  await page.goto(sheet.url)
  async function checkAlignment() {
    const deltas = await page.locator('li[data-checked]').evaluateAll((items) =>
      items.map((li) => {
        const check = li.querySelector('input').getBoundingClientRect()
        const range = document.createRange()
        range.selectNodeContents(li.querySelector('p'))
        const text = range.getClientRects()[0]
        return Math.abs(
          check.top + check.height / 2 - text.top - text.height / 2,
        )
      }),
    )
    assert.equal(deltas.length, 2)
    assert(deltas.every((delta) => delta < 3))
  }
  await page.waitForSelector('#actions [title=편집]')
  await checkAlignment()
  await page.click('#actions [title=편집]')
  await page.locator('li[data-checked] input').first().check()
  await checkAlignment()
  const table = page.locator('.wikicrew-md table.children')
  const at = (row, col) =>
    table.locator('tr').nth(row).locator('td,th').nth(col)
  const edit = (action) =>
    page.click('#tableTools [data-action="' + action + '"]')
  await at(1, 0).click()
  assert.equal(await page.locator('#format #tableTools').count(), 0)
  await page.waitForSelector('.milkdown-table-block #tableTools')
  await edit('addRowAfter')
  await page.keyboard.insertText('개발')
  await edit('addColumnAfter')
  await page.keyboard.insertText('진행 중')
  await at(3, 0).click()
  await edit('deleteRow')
  await at(1, 2).click()
  await edit('deleteColumn')
  await page.click('#actions [title=저장]')
  await page.waitForSelector('#actions [title=편집]')
  await page.reload()
  await table.waitFor()
  await checkAlignment()
  assert.deepEqual(
    await table
      .locator('tr')
      .evaluateAll((rows) =>
        rows.map((r) => [...r.cells].map((c) => c.textContent)),
      ),
    [
      ['작업', ''],
      ['설계', ''],
      ['개발', '진행 중'],
    ],
  )
  const raw = (await call('read', { id: sheet.id })).text
  assert(
    raw.includes('[x] 확인 항목') &&
      raw.includes('진행 중') &&
      !raw.includes('수현') &&
      !raw.includes('지민'),
  )
  console.log(
    'Checklist layout, table row/column edits, reload and MCP read passed',
  )
  await page.selectOption('#side select', 'en')
  await page.click('#actions [title=Edit]')
  await page.locator('li[data-checked] input').first().uncheck()
  await at(2, 0).click()
  await page.click('#tableTools [title="Row below"]')
  await page.keyboard.insertText('QA 점검')
  await page.keyboard.press('Tab')
  await page.keyboard.insertText('Ready')
  await page.click('#actions [title=Save]')
  await page.waitForSelector('#actions [title=Edit]')
  await page.selectOption('#side select', 'ko')
  await page.waitForSelector('#actions [title=편집]')
  assert.equal(await at(3, 0).textContent(), 'QA 점검')
  assert.equal(await at(3, 1).textContent(), 'Ready')
  assert.equal(
    await page.locator('li[data-checked] input').first().isChecked(),
    false,
  )
  const bilingual = (await call('read', { id: sheet.id })).text
  assert(bilingual.includes('QA 점검') && bilingual.includes('Ready'))
  console.log('English edit, Korean reopen and bilingual MCP read passed')
  const site = await call('create', {
    title,
    kind: 'html',
    entry: 'index.html',
    files: [
      {
        path: 'index.html',
        text: '<!doctype html><h1>WikiCrew</h1><script type="module" src="/assets/app.js"></script>',
      },
      {
        path: 'assets/app.js',
        text: 'document.querySelector("h1").textContent="Live module"',
      },
      {
        path: 'assets/test.bin',
        base64: Buffer.alloc(1024 * 1024 * 2, 3).toString('base64'),
      },
    ],
  })
  created.push(site.id)
  await page.goto(site.url)
  await page.frameLocator('#preview').getByText('Live module').waitFor()
  await call('update', {
    id: site.id,
    revision: 1,
    remove: ['assets/test.bin'],
    files: [
      {
        path: 'assets/app.js',
        text: 'document.querySelector("h1").textContent="Edited module"',
      },
    ],
  })
  await page.reload()
  await page.frameLocator('#preview').getByText('Edited module').waitFor()
  console.log('MCP HTML import, 2 MiB binary, JS module and file update passed')
  const graph =
    'flowchart TD\n' +
    Array.from(
      { length: 50 },
      (_, i) => 'N' + i + '[Step ' + i + ']-->N' + (i + 1),
    ).join('\n')
  const note = await call('create', {
    title,
    kind: 'md',
    entry: 'doc.md',
    files: [
      {
        path: 'doc.md',
        text:
          '# WikiCrew\n\n```mermaid\n' +
          graph +
          '\n```\n\n```math\nE=mc^2\n```',
      },
    ],
  })
  created.push(note.id)
  await page.goto(note.url)
  await page
    .frameLocator('iframe[title=Mermaid]')
    .locator('svg')
    .first()
    .waitFor()
  await page.click('[title="편집"]')
  await page.locator('.katex').waitFor()
  await page
    .frameLocator('.wikicrew-md iframe')
    .locator('#preview > svg')
    .waitFor()
  await page.waitForFunction(
    () => document.querySelector('.wikicrew-md iframe')?.clientHeight > 4000,
  )
  const dimensions = await page
    .frameLocator('.wikicrew-md iframe')
    .locator('#preview > svg')
    .evaluate((e) => [innerHeight, e.getBoundingClientRect().height])
  assert(Math.abs(dimensions[0] - dimensions[1]) < 2)
  await page.locator('.block .embed-preview').first().hover()
  await page.click('.block [title="크게 보기"]')
  await page.frameLocator('dialog iframe').locator('#preview > svg').waitFor()
  await page.click('dialog [title=확대]')
  await page.click('#close')
  await page.click('button[title="draw.io"]')
  await page
    .frameLocator('dialog iframe')
    .locator('.geSidebar .geItem')
    .first()
    .click()
  await page.click('[title="다이어그램 저장"]')
  await page.waitForSelector('img[alt="draw.io"]')
  await page.click('[title="저장"]')
  await page.waitForSelector('[title="공유"]')
  const content = (await call('read', { id: note.id })).text
  assert(
    content.includes('.drawio.png') &&
      content.includes('E=mc^2') &&
      content.includes(graph),
  )
  console.log(
    'Tall Mermaid, zoom, KaTeX, draw.io, browser save and MCP read passed',
  )
  await page.click('[title="공유"]')
  await page.click('[title="공개 링크 만들기"]')
  const url = await page.locator('dialog input').inputValue()
  const guest = await browser.newPage({
    viewport: { width: 390, height: 800 },
    isMobile: true,
    hasTouch: true,
  })
  guest.setDefaultTimeout(12000)
  await guest.goto(url)
  await guest
    .frameLocator('iframe[title=Mermaid]')
    .locator('svg')
    .first()
    .waitFor()
  await guest.locator('.katex').waitFor()
  assert.equal(await guest.locator('.object-tools').count(), 0)
  const image = await guest.locator('img[alt="draw.io"]').evaluate((i) => i.src)
  assert.equal((await guest.request.get(image)).status(), 200)
  await page.click('[title="공유 해제"]')
  await page.waitForSelector('dialog', { state: 'hidden' })
  assert.equal((await guest.request.get(image)).status(), 404)
  await guest.reload()
  await guest.locator('#desk .empty').waitFor()
  console.log('Opt-in mobile sharing and attachment revocation passed')
} finally {
  for (const id of created) {
    const doc = await call('describe', { id })
    assert.equal(doc.title, title)
    await call('delete', { id, revision: doc.revision })
  }
  assert.equal((await call('list', { query: title })).total, 0)
  await browser.close()
  await client.close()
  console.log('Smoke documents cleaned up')
}
