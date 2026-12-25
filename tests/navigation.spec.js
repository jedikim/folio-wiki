import { test } from '@playwright/test'
import { checkWorkspace } from '../ops/workspace-check.mjs'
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
