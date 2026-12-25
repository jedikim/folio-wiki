// Credentials must belong to two different authorized wiki accounts.
import { chromium } from '@playwright/test'
import { checkMentions } from './mention-check.mjs'
import assert from 'node:assert/strict'
const {
  WIKICREW_URL,
  ADMIN_USER,
  ADMIN_PASSWORD,
  WIKICREW_PEER_USER,
  WIKICREW_PEER_PASSWORD,
  WIKICREW_EVIDENCE,
} = process.env
assert(
  WIKICREW_URL &&
    ADMIN_USER &&
    ADMIN_PASSWORD &&
    WIKICREW_PEER_USER &&
    WIKICREW_PEER_PASSWORD &&
    ADMIN_USER !== WIKICREW_PEER_USER,
)
const browser = await chromium.launch()
try {
  await checkMentions(browser, {
    baseURL: WIKICREW_URL,
    owner: [ADMIN_USER, ADMIN_PASSWORD],
    peer: [WIKICREW_PEER_USER, WIKICREW_PEER_PASSWORD],
    evidence: WIKICREW_EVIDENCE,
  })
} finally {
  await browser.close()
}
