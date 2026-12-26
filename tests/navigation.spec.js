import { test } from '@playwright/test'
import { checkWorkspace } from '../ops/workspace-check.mjs'
import { checkSidebar } from '../ops/sidebar-check.mjs'
test('WikiCrew page tree and portable Mermaid styles in two languages', async ({
  page,
}) => {
  test.setTimeout(65000)
  await checkWorkspace(page, {
    user: 'admin',
    password: 'test-only-12345',
    evidence: process.env.WIKICREW_STYLE_EVIDENCE,
  })
})

for (const mobile of [false, true]) {
  test.describe(mobile ? 'Mobile' : 'Desktop', () => {
    test.use({
      hasTouch: mobile,
      viewport: mobile
        ? { width: 375, height: 800 }
        : { width: 1280, height: 900 },
    })
    test('only one sidebar section expands, even after reload and migration', async ({
      page,
    }) => {
      await checkSidebar(page, {
        mobile,
        user: 'admin',
        password: 'test-only-12345',
      })
    })
  })
}
