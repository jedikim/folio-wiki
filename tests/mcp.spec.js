import { test, expect } from '@playwright/test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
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
  const client = new Client({ name: 'wikigent-tests', version: '1.0' })
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['mcp.mjs'],
      env: {
        WIKIGENT_URL: baseURL,
        WIKIGENT_TOKEN: token,
        WIKIGENT_INBOX: inbox,
      },
    }),
  )
  const tool = async (name, args, fail = false) => {
    const result = await client.callTool({
      name: 'wikigent_' + name,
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
    const tools = (await client.listTools()).tools
    expect(tools).toHaveLength(11)
    expect(tools.some((t) => t.name === 'wikigent_ask')).toBe(true)
    expect(
      await tool('ask', { query: 'Does this account have a key?' }, true),
    ).toContain('403')
    const { id, url, files } = await tool('create', {
      title: 'nested',
      kind: 'html',
      entry: 'index.html',
      folder: 'demo',
    })
    expect(files.length).toBe(4)
    expect(await tool('comments', { id }, true)).toContain('404')
    expect((await tool('list', { query: 'nested' })).documents[0].id).toBe(id)
    expect(
      (await tool('list', { query: 'module works' })).documents.map(
        (doc) => doc.id,
      ),
    ).toContain(id)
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
      (t) => (localStorage.wikigent = t),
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
    // Only All pages should list the other account's document.
    await page.click('#mine-tree-toggle')
    await expect(page.locator('#mine-tree-pages')).toBeVisible()
    await expect(
      page.locator('#mine-tree-pages [data-page="' + id + '"]'),
    ).toHaveCount(0)
    await expect(page.locator('#tree-pages')).toBeHidden()
    await page.click('#tree-toggle')
    await expect(page.locator('#mine-tree-pages')).toBeHidden()
    await expect(
      page.locator('#tree-pages [data-page="' + id + '"]'),
    ).toHaveCount(1)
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
    expect(
      (
        await request.post('/api/tags', {
          headers,
          data: { id, revision: 2, tags: ['fileSearch', 'Module'] },
        })
      ).ok(),
    ).toBeTruthy()
    expect(
      (await tool('list', { query: '#filesearch #module' })).documents.map(
        (doc) => doc.id,
      ),
    ).toContain(id)
    expect(
      (await tool('list', { query: '#moduleX' })).documents.map(
        (doc) => doc.id,
      ),
    ).not.toContain(id)
    await tool('delete', { id, revision: 3 })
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
    const content =
      '지난 출시일은 월요일입니다.\n\n이번 **출시일** 확인 부탁드립니다.'
    const reviewDoc = await tool('create', {
      kind: 'md',
      title: '두 번째 인용',
      entry: 'index.md',
      files: [
        { path: 'index.md', text: content },
        { path: 'assets/keep', text: 'kept' },
      ],
    })
    const ref = { id: reviewDoc.id }
    const review = '/api/review/' + ref.id + '/'
    const mcp = { Authorization: 'Bearer ' + token }
    const secondToken = (
      await (await request.post('/api/token', { headers: other })).json()
    ).token
    const second = { Authorization: 'Bearer ' + secondToken }
    const anchor = {
      quote: '출시일',
      before: '이번 ',
      after: ' 확인',
      offset: 15,
      ordinal: 2,
      matches: 2,
    }
    const post = async (data, who = other) =>
      request.post(review + 'comments', { data, headers: who })
    await post({
      action: 'add',
      message: '@admin 금요일로 변경해 주세요',
      revision: 1,
      anchor,
    })
    expect((await request.get(review + 'feedback')).status()).toBe(401)
    expect(
      (await request.get(review + 'versions', { headers: mcp })).status(),
    ).toBe(403)
    const discussion = await tool('comments', ref)
    const [question] = discussion.comments
    expect(question.mentions).toEqual(['admin'])
    expect(question.canEditPassage).toBe(true)
    expect(question.range.start).toBe(content.lastIndexOf('출시일'))
    expect(question.author).toBe(data.name)
    const change = {
      commentId: question.id,
      revision: 1,
      expected: '출시일',
      replacement: '금요일',
    }
    const edit = (args = {}, fail = false) =>
      tool('edit_comment_passage', { ...ref, ...change, ...args }, fail)
    expect(
      (
        await request.post(review + 'feedback', {
          headers: second,
          data: change,
        })
      ).status(),
    ).toBe(403)
    expect(
      (
        await post({ action: 'resolve', id: question.id, done: true }, mcp)
      ).status(),
    ).toBe(403)
    expect(await edit({ expected: '다른 말' }, true)).toContain('409')
    await page.goto(reviewDoc.url)
    await expect(page.locator('.wikigent-md strong')).toHaveText('출시일')
    expect((await edit()).revision).toBe(2)
    expect(await edit({}, true)).toContain('409')
    const answer = await tool('reply', {
      ...ref,
      commentId: question.id,
      message: '@' + data.name + ' 금요일로 수정했습니다.',
    })
    expect(answer.author).toBe('admin')
    expect(answer.parent).toBe(question.id)
    await page.click('.inbox-toggle')
    await page
      .locator('.inbox-item.unread')
      .filter({ hasText: '금요일로 수정했습니다.' })
      .click()
    await expect(page.locator('.current-note')).toContainText(
      '금요일로 수정했습니다.',
    )
    await expect(page.locator('.wikigent-md strong')).toHaveText('금요일')
    const nested = await tool('reply', {
      ...ref,
      commentId: answer.id,
      message: '원문 확인 부탁드립니다.',
    })
    expect(nested.parent).toBe(answer.id)
    const updated = await tool('comments', ref)
    expect(updated.comments[0].anchor.quote).toBe('금요일')
    expect(updated.comments[2].threadId).toBe(question.id)
    expect((await tool('read', ref)).text).toBe(
      content.replace('**출시일**', '**금요일**'),
    )
    expect((await tool('read', { ...ref, path: 'assets/keep' })).text).toBe(
      'kept',
    )
    expect(
      (await (await request.get(review + 'versions', { headers })).json())[0],
    ).toMatchObject({ revision: 2, source: 'mcp' })
    expect(
      (
        await (
          await request.get('/api/notifications', { headers: other })
        ).json()
      ).rows.some((n) => n.comment === answer.id),
    ).toBe(true)
    await post({ action: 'resolve', id: question.id, done: true })
    expect(
      await tool(
        'reply',
        { ...ref, commentId: answer.id, message: 'no' },
        true,
      ),
    ).toContain('409')
    expect(
      await edit(
        { revision: 2, expected: '금요일', replacement: '토요일' },
        true,
      ),
    ).toContain('409')
    await post({
      action: 'add',
      message: 'Which one?',
      revision: 2,
      anchor: { quote: '일', before: '', after: '', offset: 1 },
    })
    const ambiguous = (await tool('comments', ref)).comments.at(-1)
    expect(ambiguous.detached).toBe(true)
    expect(
      await edit(
        { revision: 2, expected: '일', commentId: ambiguous.id },
        true,
      ),
    ).toContain('409')
    await tool('delete', { ...ref, revision: 2 })
    await request.post('/api/revoke', { headers })
    expect(await tool('list', {}, true)).toContain('401')
  } finally {
    await client.close()
  }
})

test('Gemini answers expose only cited documents and preserve paragraph links over stdio', async () => {
  const docs = [randomUUID(), randomUUID(), randomUUID()]
  const requests = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw)
    requests.push({ url: req.url, body })
    res.setHeader('Content-Type', 'application/json')
    const hits = docs.map((doc, i) => ({
      doc,
      title: 'Source ' + i,
      revision: 5,
      path: i === 2 ? 'guide/index.html' : 'index.md',
      location: 'Guide',
      line: i + 1,
      text: 'not returned',
      vector: [0.2],
    }))
    const answer =
      body.query === 'unknown'
        ? []
        : [
            { text: 'First paragraph.', sources: [3, 3, 1] },
            { text: 'Second paragraph.', sources: [1] },
          ]
    res.end(
      JSON.stringify({
        hits,
        answer,
        model: 'gemini-3.5-flash-lite',
        retrieval: body.retrieval,
        fileCount: hits.length,
      }),
    )
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = 'http://127.0.0.1:' + server.address().port
  const c = new Client({ name: 'ask-qa', version: '1.0' })
  try {
    await c.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: ['mcp.mjs'],
        env: { WIKIGENT_URL: origin, WIKIGENT_TOKEN: 'test-only' },
      }),
    )
    const ask = (args) => c.callTool({ name: 'wikigent_ask', arguments: args })
    const r = await ask({ query: 'explain', lang: 'en', mode: 'semantic' })
    expect(r.isError).not.toBe(true)
    const out = r.structuredContent
    expect(requests[0]).toEqual({
      url: '/api/ai/query',
      body: {
        query: 'explain',
        lang: 'en',
        retrieval: 'semantic',
        mode: 'ask',
      },
    })
    expect(out.sources.map((s) => s.doc)).toEqual([docs[2], docs[0]])
    expect(out.sources[0].path).toBe('guide/index.html')
    expect(out.answer).toBe(
      'First paragraph. [1](' +
        origin +
        '/d/' +
        docs[2] +
        ') [2](' +
        origin +
        '/d/' +
        docs[0] +
        ')\n\nSecond paragraph. [2](' +
        origin +
        '/d/' +
        docs[0] +
        ')',
    )
    expect(r.content[0].text).toContain('**Sources**')
    expect(JSON.stringify(r)).not.toContain('not returned')
    expect(JSON.stringify(r)).not.toContain(docs[1])
    const empty = await ask({ query: 'unknown', doc: docs[2] })
    expect(requests[1].body).toEqual({
      query: 'unknown',
      doc: docs[2],
      lang: 'ko',
      retrieval: 'hybrid',
      mode: 'ask',
    })
    expect(empty.structuredContent.status).toBe('insufficient_evidence')
    expect(empty.structuredContent.sources).toEqual([])
    expect(empty.content[0].text).not.toContain('/d/')
    const ja = await ask({ query: '説明してください', lang: 'ja' })
    expect(requests[2].body.lang).toBe('ja')
    expect(ja.content[0].text).toContain('**根拠資料**')
    expect(ja.content[0].text).toContain('3行目')
    const noMatch = await ask({ query: 'unknown', lang: 'ja' })
    expect(noMatch.content[0].text).toContain('根拠が見つかりません')
  } finally {
    await c.close()
    server.close()
  }
})
