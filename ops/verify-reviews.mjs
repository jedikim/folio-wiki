// Credentials must belong to two different authorized wiki accounts.
import { chromium } from '@playwright/test'
import { checkReview } from './review-check.mjs'
import assert from 'node:assert/strict'
const {
  FOLIO_URL,
  ADMIN_USER,
  ADMIN_PASSWORD,
  FOLIO_PEER_USER,
  FOLIO_PEER_PASSWORD,
  FOLIO_EVIDENCE,
} = process.env
assert(
  FOLIO_URL &&
    ADMIN_USER &&
    ADMIN_PASSWORD &&
    FOLIO_PEER_USER &&
    FOLIO_PEER_PASSWORD &&
    ADMIN_USER !== FOLIO_PEER_USER,
)
const browser = await chromium.launch()
try {
  await checkReview(browser, {
    baseURL: FOLIO_URL,
    owner: [ADMIN_USER, ADMIN_PASSWORD],
    peer: [FOLIO_PEER_USER, FOLIO_PEER_PASSWORD],
    evidence: FOLIO_EVIDENCE,
  })
} finally {
  await browser.close()
}
