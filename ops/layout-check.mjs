import { expect } from '@playwright/test'

export async function checkLayout(
  p,
  { user, password, touch = false, evidence },
) {
  const press = (selector) => (touch ? p.tap(selector) : p.click(selector))
  const size = (width) => p.setViewportSize({ width, height: 820 })
  const shot = async (selector, stage) => {
    if (evidence)
      await p
        .locator(selector)
        .screenshot({ path: evidence + '-' + stage + '.png' })
  }
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await size(touch ? 375 : 1340)
  await p.goto('/')
  if (!touch) await p.selectOption('#login select', 'en')
  await p.fill('[name=name]', user)
  await p.fill('[name=password]', password)
  await press('#signin button')
  await p.waitForSelector('#library')
  try {
    await press('#library .create')
    const kind = p.locator('#new-kind')
    const encrypt = p.locator('.encrypt-toggle')
    const hint = p.locator('.new-hint')
    await expect(kind).toHaveValue('md')
    await expect(encrypt).not.toBeChecked()
    await expect(hint).toBeHidden()
    await p.fill('#new-title', touch ? '디자인 리뷰' : 'Design review')
    await press('.new-encrypt')
    await expect(encrypt).toBeChecked()
    await expect(hint).toBeVisible()
    await shot('#modal', 'dialog')
    await kind.selectOption('board')
    await expect(encrypt).toBeHidden()
    await expect(encrypt).toBeDisabled()
    await expect(hint).toBeHidden()
    await kind.selectOption('html')
    await expect(encrypt).toBeEnabled()
    await expect(hint).toBeVisible()
    await shot('#modal', 'html')
    await kind.selectOption('md')
    await expect(encrypt).toBeEnabled()
    await expect(encrypt).toBeChecked()
    await expect(hint).toBeVisible()
    await kind.selectOption('html')
    await press('.new-encrypt')
    await p.press('#new-title', 'Enter')
    await expect(p.locator('#visual')).toBeVisible()
    await expect(p.locator('.vault-pad')).toHaveCount(0)
    await press('#actions [title="' + (touch ? '취소' : 'Cancel') + '"]')
    await press('#library .create')
    await expect(kind).toHaveValue('md')
    await expect(encrypt).not.toBeChecked()
    await press('#create-page')
    const strip = p.locator('.tool-strip')
    const left = p.locator('.tool-step[data-direction=left]')
    const right = p.locator('.tool-step[data-direction=right]')
    await expect(strip).toBeVisible()
    const visibleTools = () =>
      strip.evaluate((n) => {
        const { left, right } = n.getBoundingClientRect()
        const buttons = [...n.querySelectorAll('button')]
        return buttons.flatMap((button, index) => {
          const box = button.getBoundingClientRect()
          if (box.left >= right - 1 || box.right <= left + 1) return []
          if (box.left < left - 1 || box.right > right + 1)
            throw new Error('Partially visible tool ' + button.title)
          return [index]
        })
      })
    const full = async () => {
      await size(1340)
      await expect(left).toBeHidden()
      await expect(right).toBeHidden()
      await expect
        .poll(() => strip.evaluate((n) => n.scrollWidth - n.clientWidth))
        .toBe(0)
      const rect = await strip.evaluate((n) => {
        const { left, right } = n.getBoundingClientRect()
        const buttons = n.querySelectorAll('button')
        return [
          Math.abs(buttons[0].getBoundingClientRect().left - left),
          Math.abs(
            buttons[buttons.length - 1].getBoundingClientRect().right - right,
          ),
        ]
      })
      expect(Math.max(...rect)).toBeLessThan(1)
    }
    if (!touch) {
      await full()
      await shot('#format', 'wide')
    }
    await size(375)
    await expect(right).toBeVisible()
    await expect(left).toBeHidden()
    expect(await strip.evaluate((n) => n.offsetHeight - n.clientHeight)).toBe(0)
    await shot('#format', 'start')
    const seen = new Set(await visibleTools())
    const step = (dir) => press('.tool-step[data-direction=' + dir + ']')
    await step('right')
    await expect(right).toBeVisible()
    await expect(left).toBeVisible()
    await shot('#format', 'middle')
    for (let i = 0; i < 6 && (await right.isVisible()); i++) {
      for (const index of await visibleTools()) seen.add(index)
      await step('right')
    }
    await expect(left).toBeVisible()
    await expect(right).toBeHidden()
    for (const index of await visibleTools()) seen.add(index)
    expect(seen.size).toBe(await strip.locator('button').count())
    await shot('#format', 'end')
    await expect(strip.locator('button').last()).toBeInViewport({ ratio: 0.98 })
    await step('left')
    await expect(right).toBeVisible()
    await expect(left).toBeVisible()
    for (let i = 0; i < 6 && (await left.isVisible()); i++) await step('left')
    await expect(left).toBeHidden()
    await expect(strip.locator('button').first()).toBeInViewport({
      ratio: 0.98,
    })
    await strip.evaluate((n) => (n.scrollLeft = n.scrollWidth))
    await expect(right).toBeHidden()
    await full()
    await size(320)
    await expect(right).toBeVisible()
    await expect(left).toBeHidden()
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
      320,
    )
    if (!touch) {
      const enabled = strip.locator('button:enabled')
      await enabled.first().focus()
      const count = await enabled.count()
      // macOS WebKit uses Option+Tab to include buttons in tab navigation.
      const option =
        process.platform === 'darwin' &&
        p.context().browser().browserType().name() === 'webkit'
      for (let i = 1; i < count; i++) {
        await p.keyboard.press(option ? 'Alt+Tab' : 'Tab')
        await expect(enabled.nth(i)).toBeFocused()
        await expect(enabled.nth(i)).toBeInViewport({ ratio: 0.95 })
      }
    }
    await press('#actions [title="' + (touch ? '취소' : 'Cancel') + '"]')
    await expect(p.locator('#library')).toBeVisible()
    expect(errors).toEqual([])
  } finally {
    const token = await p.evaluate(() => localStorage.wikigent)
    await p.request.post('/api/logout', {
      headers: { Authorization: 'Bearer ' + token },
      data: {},
    })
  }
}
