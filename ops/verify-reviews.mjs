// Credentials must belong to two different authorized wiki accounts.
import { chromium } from '@playwright/test'
import { checkReview } from './review-check.mjs'
import assert from 'node:assert/strict'
const {
  WIKIGENT_URL,
  ADMIN_USER,
  ADMIN_PASSWORD,
  WIKIGENT_PEER_USER,
  WIKIGENT_PEER_PASSWORD,
  WIKIGENT_EVIDENCE,
} = process.env
assert(
  WIKIGENT_URL &&
    ADMIN_USER &&
    ADMIN_PASSWORD &&
    WIKIGENT_PEER_USER &&
    WIKIGENT_PEER_PASSWORD &&
    ADMIN_USER !== WIKIGENT_PEER_USER,
)
const browser = await chromium.launch()
try {
  await checkReview(browser, {
    baseURL: WIKIGENT_URL,
    owner: [ADMIN_USER, ADMIN_PASSWORD],
    peer: [WIKIGENT_PEER_USER, WIKIGENT_PEER_PASSWORD],
    evidence: WIKIGENT_EVIDENCE,
  })
} finally {
  await browser.close()
}
