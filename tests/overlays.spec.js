import { test } from '@playwright/test'
import { checkOverlays } from '../ops/overlay-check.mjs'
for (const touch of [false, true])
  test.describe(touch ? 'touch' : 'mouse', () => {
    test.use({ hasTouch: touch })
    test('floating tools in nested media, tables and diagrams never move the text', async ({
      page,
    }) => {
      await checkOverlays(page, {
        user: 'admin',
        password: 'test-only-12345',
        touch,
        evidence: touch ? null : process.env.WIKICREW_OVERLAY_EVIDENCE,
      })
    })
  })
