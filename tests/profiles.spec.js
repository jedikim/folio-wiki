import { test } from '@playwright/test'
import { checkProfiles } from '../ops/profile-check.mjs'
test('one profile name per ID across the whole team workspace', async ({
  browser,
  baseURL,
  browserName,
}) => {
  test.setTimeout(85000)
  await checkProfiles(browser, {
    baseURL,
    owner: ['admin', 'test-only-12345'],
    peer: ['profile_' + browserName, 'test-only-12345'],
    createPeer: true,
  })
})
