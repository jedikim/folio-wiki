// Explicit live smoke test. Uses only synthetic data. Removes the temporary documents in finally.
import { chromium } from '@playwright/test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
const { ADMIN_USER, ADMIN_PASSWORD, FOLIO_URL, FOLIO_TOKEN } = process.env
assert(ADMIN_USER && ADMIN_PASSWORD && FOLIO_URL && FOLIO_TOKEN)
const client = new Client({ name: 'folio-smoke', version: '1.0' })
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: ['mcp.mjs'],
    env: { FOLIO_URL, FOLIO_TOKEN },
  }),
)
const browser = await chromium.launch()
const page = await browser.newPage()
page.setDefaultTimeout(15000)
const title = 'Folio smoke ' + randomUUID()
const created = []
async function call(name, args) {
  const r = await client.callTool({ name: 'folio_' + name, arguments: args })
  if (r.isError)
    throw Error(name + ' failed: ' + r.content[0].text.slice(0, 80))
  return JSON.parse(r.content[0].text)
}
try {
  await page.goto(FOLIO_URL)
  await page.fill('[name=name]', ADMIN_USER)
  await page.fill('[name=password]', ADMIN_PASSWORD)
  await page.click('#signin button')
  await page.waitForSelector('#library')
  console.log('HTTPS login passed')
  const site = await call('create', {
    title,
    kind: 'html',
    entry: 'index.html',
    files: [
      {
        path: 'index.html',
        text: '<!doctype html><h1>Folio</h1><script type="module" src="/assets/app.js"></script>',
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
  const note = await call('create', {
    title,
    kind: 'md',
    entry: 'doc.md',
    files: [
      { path: 'doc.md', text: '# Folio\n\n```mermaid\ngraph TD\nA-->B\n```' },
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
  assert((await call('read', { id: note.id })).text.includes('.drawio.png'))
  console.log('Mermaid, draw.io, browser save and MCP read passed')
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
