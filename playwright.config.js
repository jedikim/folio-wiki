import { defineConfig } from '@playwright/test'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
const launchOptions = {}
if (process.platform === 'darwin') {
  const home = mkdtempSync('/private/tmp/wikicrew-browser-')
  mkdirSync(home + '/Library/Application Support/Firefox/Profiles', {
    recursive: true,
  })
  launchOptions.env = { ...process.env, CFFIXED_USER_HOME: home, HOME: home }
}
const url = 'http://127.0.0.1:18745'
export default defineConfig({
  testDir: 'tests',
  workers: 1,
  timeout: 30000,
  use: { launchOptions, baseURL: url, actionTimeout: 5500 },
  webServer: {
    command: 'node server.mjs',
    url,
    env: {
      PORT: '18745',
      ADMIN_PASSWORD: 'test-only-12345',
      DATA_DIR: mkdtempSync(tmpdir() + '/wikicrew-'),
    },
  },
})
