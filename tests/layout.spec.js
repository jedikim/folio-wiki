import { test } from '@playwright/test'
import { checkLayout } from '../ops/layout-check.mjs'
for (const touch of [false, true]) {
  test.describe(touch ? 'Touch' : 'Desktop', () => {
    test.use({ hasTouch: touch })
    test('page type, Markdown encryption, responsive toolbar and scroll controls', async ({
      page,
    }) => {
      await checkLayout(page, {
        touch,
        user: 'admin',
        password: 'test-only-12345',
        evidence: process.env.SHOTS
          ? '.cache/evidence/layout101-' + (touch ? 'mobile' : 'desktop')
          : undefined,
      })
    })
  })
}
