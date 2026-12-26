import { test, expect } from '@playwright/test'

test('desktop owner to mobile reader with one shared document password and owner-only writes', async ({
  browser,
  baseURL,
  browserName,
  request,
}) => {
  test.setTimeout(60000)
  const account = 'mobile_reader_' + browserName
  const password = 'account-for-testing'
  const owner = await browser.newPage({ baseURL })
  const reader = await browser.newPage({
    baseURL,
    hasTouch: true,
    viewport: { width: 360, height: 740 },
  })
  const signIn = async (p, user, pass) => {
    await p.goto('/')
    await p.fill('[name=name]', user)
    await p.fill('[name=password]', pass)
    await p.click('#signin button')
    await p.waitForSelector('#library')
    return {
      Authorization:
        'Bearer ' + (await p.evaluate(() => localStorage.wikicrew)),
    }
  }
  const submit = async (p) => {
    await p.fill('.vault-pad input', 'Wiki Crew!')
    const press = (s) => (p === owner ? p.click(s) : p.tap(s))
    for (const n of '0194') await press('.vault-pad [data-digit="' + n + '"]')
    await press('.vault-pad .primary')
  }
  const screen = async (p, file) => {
    if (process.env.VAULT_SHOTS)
      await p.screenshot({ path: '.cache/evidence/v10-' + file + '.png' })
  }
  try {
    const admin = await signIn(owner, 'admin', 'test-only-12345')
    expect(
      (
        await request.post('/api/users', {
          headers: admin,
          data: { name: account, password },
        })
      ).ok(),
    ).toBe(true)
    await owner.click('#library .create')
    const label = '디자인 리뷰 · ' + browserName
    await owner.fill('#new-title', label)
    await owner.click('#modal .encrypt-toggle')
    await owner.click('#create-page')
    await submit(owner)
    await submit(owner)
    await owner.click('#actions .mode')
    await owner.fill(
      '#source',
      '## 검토 목록\n\n- [x] 메뉴 구조\n- [ ] 아이콘 검토\n',
    )
    await owner.click('#actions .primary')
    await owner.waitForSelector('#actions [title="다시 잠그기"]')
    const doc = owner.url().split('/').at(-1)
    await owner.click('.tag-add')
    await owner.fill('#modal input', '#디자인 #회의')
    await owner.click('#modal .primary')
    await owner.waitForSelector('#tagBar .tag')
    const headers = await signIn(reader, account, password)
    await reader.tap('#searchAll')
    await reader.tap('[data-scope=tags]')
    await reader.fill('.search-box input', '디자인 회의')
    const target = reader.locator('.result').filter({ hasText: label })
    await expect(target).toHaveCount(1)
    await screen(reader, 'tags')
    await target.tap()
    await reader.waitForSelector('.vault-pad')
    await expect(reader.locator('#surface')).toBeEmpty()
    await screen(reader, 'unlock')
    await submit(reader)
    await expect(reader.locator('.wikicrew-md')).toContainText('아이콘 검토')
    await expect(
      reader.locator('#actions [title=편집],#tagBar .tag-add'),
    ).toHaveCount(0)
    await expect(reader.locator('.wikicrew-md input').first()).toBeChecked()
    await screen(reader, 'read')
    expect(
      await reader.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(360)
    const metadata = await (
      await request.get('/api/docs/' + doc, { headers })
    ).json()
    const tagReply = await request.post('/api/tags', {
      headers,
      data: { id: doc, revision: metadata.revision, tags: [] },
    })
    expect(tagReply.status()).toBe(403)
    const endpoint = '/api/vault/' + doc
    await expect(
      reader.locator('#relations [title="문서 암호화 해제"]'),
    ).toHaveCount(0)
    expect(
      (
        await request.post(endpoint + '/decrypt', {
          headers,
          data: { revision: metadata.revision },
        })
      ).status(),
    ).toBe(403)
    const envelope = await (await request.get(endpoint, { headers })).json()
    const contentReply = await request.put(endpoint, {
      headers,
      data: {
        request: crypto.randomUUID(),
        revision: metadata.revision,
        title: metadata.title,
        index: envelope.index,
        blobs: [],
      },
    })
    expect(contentReply.status()).toBe(403)
    await reader.tap('#actions [title="다시 잠그기"]')
    await expect(reader.locator('#surface')).toBeEmpty()
    await owner.click('#actions [title=편집]')
    await owner.click('#actions .mode')
    await owner.fill('#source', '수정 후 다시 열기')
    await expect(owner.locator('#meta')).toContainText('자동 저장됨')
    await reader.goto(owner.url())
    await submit(reader)
    await expect(reader.locator('.wikicrew-md')).toContainText(
      '수정 후 다시 열기',
    )
  } finally {
    await reader.close()
    await owner.close()
  }
})
