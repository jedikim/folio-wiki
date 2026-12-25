import { test } from '@playwright/test'
import { checkMentions } from '../ops/mention-check.mjs'
test('nested comments notify the two accounts and CC stays private across downloads', async ({
  browser,
  baseURL,
  browserName,
}) => {
  test.setTimeout(85000)
  await checkMentions(browser, {
    baseURL,
    owner: ['admin', 'test-only-12345'],
    peer: ['mention_' + browserName, 'peer-only-12345'],
    createPeer: true,
    evidence: process.env.WIKICREW_MENTION_SCREEN,
  })
})
