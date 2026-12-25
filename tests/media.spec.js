import { test, expect } from '@playwright/test'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { unzipSync } from 'fflate'
import { readFileSync } from 'node:fs'

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+iJ2QAAAAASUVORK5CYII=',
  'base64',
)
const mp4 = Buffer.from(
  'AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAMybW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAAfQAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAlx0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAAfQAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAACAAAAAgAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAH0AAAAAAABAAAAAAHUbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAABAAAAAIABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABf21pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAT9zdGJsAAAAv3N0c2QAAAAAAAAAAQAAAK9hdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAACAAIABIAAAASAAAAAAAAAABFUxhdmM2Mi4yOC4xMDIgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAANWF2Y0MBZAAK/+EAGGdkAAqs2UlsBEAAAAMAQAAAAwIDxIllgAEABmjr48siwP34+AAAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAAt0AAAAAAAAAAYc3R0cwAAAAAAAAABAAAAAgAAEAAAAAAUc3RzcwAAAAAAAAABAAAAAQAAABxzdHNjAAAAAAAAAAEAAAABAAAAAgAAAAEAAAAcc3RzegAAAAAAAAAAAAAAAgAAAtAAAAANAAAAFHN0Y28AAAAAAAAAAQAAA2IAAABidWR0YQAAAFptZXRhAAAAAAAAACFoZGxyAAAAAAAAAABtZGlyYXBwbAAAAAAAAAAAAAAAAC1pbHN0AAAAJal0b28AAAAdZGF0YQAAAAEAAAAATGF2ZjYyLjEyLjEwMgAAAAhmcmVlAAAC5W1kYXQAAAKtBgX//6ncRem95tlIt5Ys2CDZI+7veDI2NCAtIGNvcmUgMTY1IHIzMjIyIGIzNTYwNWEgLSBILjI2NC9NUEVHLTQgQVZDIGNvZGVjIC0gQ29weWxlZnQgMjAwMy0yMDI1IC0gaHR0cDovL3d3dy52aWRlb2xhbi5vcmcveDI2NC5odG1sIC0gb3B0aW9uczogY2FiYWM9MSByZWY9MyBkZWJsb2NrPTE6MDowIGFuYWx5c2U9MHgzOjB4MTEzIG1lPWhleCBzdWJtZT03IHBzeT0xIHBzeV9yZD0xLjAwOjAuMDAgbWl4ZWRfcmVmPTEgbWVfcmFuZ2U9MTYgY2hyb21hX21lPTEgdHJlbGxpcz0xIDh4OGRjdD0xIGNxbT0wIGRlYWR6b25lPTIxLDExIGZhc3RfcHNraXA9MSBjaHJvbWFfcXBfb2Zmc2V0PS0yIHRocmVhZHM9MSBsb29rYWhlYWRfdGhyZWFkcz0xIHNsaWNlZF90aHJlYWRzPTAgbnI9MCBkZWNpbWF0ZT0xIGludGVybGFjZWQ9MCBibHVyYXlfY29tcGF0PTAgY29uc3RyYWluZWRfaW50cmE9MCBiZnJhbWVzPTMgYl9weXJhbWlkPTIgYl9hZGFwdD0xIGJfYmlhcz0wIGRpcmVjdD0xIHdlaWdodGI9MSBvcGVuX2dvcD0wIHdlaWdodHA9MiBrZXlpbnQ9MjUwIGtleWludF9taW49NCBzY2VuZWN1dD00MCBpbnRyYV9yZWZyZXNoPTAgcmNfbG9va2FoZWFkPTQwIHJjPWNyZiBtYnRyZWU9MSBjcmY9MjMuMCBxY29tcD0wLjYwIHFwbWluPTAgcXBtYXg9NjkgcXBzdGVwPTQgaXBfcmF0aW89MS40MCBhcT0xOjEuMDAAgAAAABtliIQAEf/+5+P8CmsrEcS+OVAGbNbXbPvwb4EAAAAJQZohbEEP/quA',
  'base64',
)
async function signIn(p) {
  await p.goto('/')
  await p.fill('[name=name]', 'admin')
  await p.fill('[name=password]', 'test-only-12345')
  await p.click('#signin button')
  await p.waitForSelector('#library')
}
test('mobile media upload, Markdown export, round trip and public video seeking', async ({
  page: p,
  browser,
}) => {
  await p.setViewportSize({ width: 375, height: 720 })
  await signIn(p)
  await p.click('#library .create')
  await p.click('dialog button[title=Markdown]')
  for (const [name, mimeType, buffer, label] of [
    ['red.png', 'image/png', png, '이미지'],
    ['movie.mp4', 'video/mp4', mp4, '동영상'],
  ]) {
    const picker = p.waitForEvent('filechooser')
    await p.click('#tools button[title=' + label + ']')
    await (await picker).setFiles({ name, mimeType, buffer })
    await expect(
      p.locator('.tiptap ' + (label === '이미지' ? 'img[src]' : 'video')),
    ).toBeVisible()
  }
  await p.click('#actions [title="저장"]')
  await p.waitForSelector('#actions [title="편집"]')
  await expect
    .poll(() => p.locator('.tiptap img[src]').evaluate((i) => i.naturalWidth))
    .toBe(1)
  await expect
    .poll(() => p.locator('.tiptap video').evaluate((i) => i.duration))
    .toBeGreaterThan(0)
  await p.click('#actions [title="파일 및 내보내기"]')
  const pending = p.waitForEvent('download')
  await p.click('button[title="전체 ZIP 내보내기"]')
  const zip = unzipSync(readFileSync(await (await pending).path()))
  const md = Buffer.from(zip['index.md']).toString()
  expect(md).toContain('![video](media/')
  expect(md).not.toContain('/site/')
  await p.click('#close')
  await p.click('#actions [title="공유"]')
  await p.click('button[title="공개 링크 만들기"]')
  const url = await p.locator('dialog input').inputValue()
  const guest = await browser.newPage()
  await guest.goto(url)
  const src = await guest.locator('.tiptap video').evaluate((x) => x.src)
  const r = await guest.request.get(src, { headers: { Range: 'bytes=1-5' } })
  expect(r.status()).toBe(206)
  expect(await r.body()).toEqual(mp4.subarray(1, 6))
  await p.click('button[title="공유 해제"]')
  expect((await guest.request.get(src)).status()).toBe(404)
  await guest.close()
})
test('mobile HTML folder, nested styles/scripts and editing a child file', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 390, height: 800 })
  await signIn(p)
  const root = mkdtempSync(tmpdir() + '/folio-demo-')
  mkdirSync(root + '/assets')
  writeFileSync(
    root + '/index.html',
    '<!doctype html><html><head><link rel="stylesheet" href="assets/style.css"></head><body><h1>test</h1><img src="/assets/image.png"><script src="assets/app.js"></script></body></html>',
  )
  writeFileSync(root + '/assets/style.css', 'h1 {color:rgb(10, 20, 30)}')
  writeFileSync(
    root + '/assets/app.js',
    'document.querySelector("h1").textContent="loaded"',
  )
  writeFileSync(root + '/assets/image.png', png)
  await p.click('#library .import')
  const choice = p.waitForEvent('filechooser')
  await p.click('[title="폴더 선택"]')
  await (await choice).setFiles(root)
  await p.click('dialog button[title=가져오기]')
  const view = p.frameLocator('#preview')
  await expect(view.locator('h1')).toHaveText('loaded')
  await expect(view.locator('h1')).toHaveCSS('color', 'rgb(10, 20, 30)')
  await expect
    .poll(() => view.locator('img').evaluate((i) => i.naturalWidth))
    .toBe(1)
  await p.click('#actions [title=편집]')
  await p.click('#actions [title="파일 및 내보내기"]')
  await p
    .locator('.filelist .row')
    .filter({ hasText: 'app.js' })
    .locator('[title="원문 수정"]')
    .click()
  await p.fill('#source', 'document.querySelector("h1").textContent="edited"')
  await p.click('[title=저장]')
  await expect(view.locator('h1')).toHaveText('edited')
})
