import { test, expect } from '@playwright/test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
test('MCP lifecycle, nested assets, conflict detection and team access', async ({
  request,
  baseURL,
  page,
  browserName,
}) => {
  const login = async (name) => {
    const r = await request.post('/api/login', {
      data: { name, password: 'test-only-12345' },
    })
    expect(r.ok()).toBeTruthy()
    return { Authorization: 'Bearer ' + (await r.json()).token }
  }
  const headers = await login('admin')
  const data = { name: 'reader' + browserName, password: 'test-only-12345' }
  expect(
    (await request.post('/api/users', { headers, data })).ok(),
  ).toBeTruthy()
  const other = await login(data.name)
  const token = (await (await request.post('/api/token', { headers })).json())
    .token
  const inbox = mkdtempSync(tmpdir() + '/inbox-')
  mkdirSync(inbox + '/demo/assets', { recursive: true })
  writeFileSync(
    inbox + '/demo/index.html',
    '<script type="module" src="assets/app.js"></script><img src="assets/a.svg"><b></b>',
  )
  writeFileSync(
    inbox + '/demo/assets/app.js',
    'document.querySelector("b").textContent=await (await fetch("assets/text.txt")).text()',
  )
  writeFileSync(inbox + '/demo/assets/text.txt', 'module works')
  writeFileSync(
    inbox + '/demo/assets/a.svg',
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle r="5"/></svg>',
  )
  writeFileSync(inbox + '/demo/.env', 'hidden')
  const client = new Client({ name: 'folio-tests', version: '1.0' })
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['mcp.mjs'],
      env: { FOLIO_URL: baseURL, FOLIO_TOKEN: token, FOLIO_INBOX: inbox },
    }),
  )
  const tool = async (name, args, fail = false) => {
    const result = await client.callTool({
      name: 'folio_' + name,
      arguments: args,
    })
    if (fail) {
      expect(result.isError).toBe(true)
      return result.content[0].text
    }
    if (result.isError) throw Error(result.content[0].text)
    return JSON.parse(result.content[0].text)
  }
  try {
    expect((await client.listTools()).tools.length).toBe(6)
    const { id, url, files } = await tool('create', {
      title: 'nested',
      kind: 'html',
      entry: 'index.html',
      folder: 'demo',
    })
    expect(files.length).toBe(4)
    expect((await tool('list', { query: 'nested' })).documents[0].id).toBe(id)
    expect((await request.get('/api/docs/' + id)).status()).toBe(401)
    const path = '/api/docs/' + id
    const read = await (await request.get(path, { headers: other })).json()
    expect(read.title).toBe('nested')
    expect(
      (
        await request.put(path, {
          headers: other,
          data: { revision: 1, title: 'no' },
        })
      ).status(),
    ).toBe(403)
    expect(
      (
        await request.delete(path, { headers: other, data: { revision: 1 } })
      ).status(),
    ).toBe(403)
    expect(
      (
        await request.post(path + '/share', {
          headers: { Authorization: 'Bearer ' + token },
          data: { revision: 1, enabled: true },
        })
      ).status(),
    ).toBe(405)
    await page.goto('/')
    await page.evaluate(
      (t) => (localStorage.folio = t),
      other.Authorization.slice(7),
    )
    await page.goto(url)
    await expect(page.frameLocator('#preview').locator('b')).toHaveText(
      'module works',
    )
    await expect
      .poll(() =>
        page
          .frameLocator('#preview')
          .locator('img')
          .evaluate((i) => i.naturalWidth),
      )
      .toBe(10)
    // A page title in the recent list may also contain the word "편집".
    await expect(
      page
        .locator('#actions')
        .getByRole('button', { name: '편집', exact: true }),
    ).toHaveCount(0)
    const patch = {
      id,
      revision: 1,
      files: [
        { path: 'assets/app.js', text: '// updated' },
        { path: 'binary.png', base64: 'AAEC' },
      ],
      remove: ['assets/a.svg'],
    }
    expect((await tool('update', patch)).revision).toBe(2)
    expect(await tool('update', patch, true)).toContain('409')
    expect((await tool('read', { id, path: 'assets/app.js' })).text).toBe(
      '// updated',
    )
    expect(
      (await tool('read', { id, path: 'binary.png', binary: true })).base64,
    ).toBe('AAEC')
    expect(
      (await tool('describe', { id })).files.map((f) => f.path),
    ).not.toContain('assets/a.svg')
    await tool('update', { id, revision: 2, remove: ['index.html'] }, true)
    await tool(
      'update',
      { id, revision: 2, files: [{ path: '../bad', text: 'x' }] },
      true,
    )
    await tool(
      'update',
      { id, revision: 2, files: [{ path: 'file', local: '../parent' }] },
      true,
    )
    await tool('delete', { id, revision: 2 })
    expect((await request.get(read.base + 'index.html')).status()).toBe(404)
    const note = await tool('create', {
      title: 'Note',
      kind: 'md',
      entry: 'note.md',
      files: [{ path: 'note.md', text: '# 한국어' }],
    })
    await tool('update', {
      id: note.id,
      revision: 1,
      files: [{ path: 'note.md', text: '**edited**' }],
    })
    expect((await tool('read', { id: note.id })).text).toBe('**edited**')
    await tool('delete', { id: note.id, revision: 2 })
    await request.post('/api/revoke', { headers })
    expect(await tool('list', {}, true)).toContain('401')
  } finally {
    await client.close()
  }
})
