import { chromium } from 'playwright'
import { signInAsOwner } from './.agents/skills/verify-slide/owner.mjs'
const origin = 'http://localhost:8821'
const browser = await chromium.launch()
for (const [w, h, name, q] of [
  [1280, 900, 'pc-slide', ''],
  [390, 844, 'sp-slide', ''],
  [320, 700, 'xs-slide', ''],
  [1280, 900, 'pc-newest', '?arrange=newest'],
  [1280, 900, 'pc-color', '?arrange=color'],
  [390, 844, 'sp-search', '?q=%E8%A8%88%E6%B8%AC'],
]) {
  const context = await browser.newContext({
    locale: 'ja-JP',
    viewport: { width: w, height: h },
  })
  await signInAsOwner(context, origin, process.argv[2])
  const page = await context.newPage()
  const errs = []
  page.on('console', (m) => m.type() === 'error' && errs.push(m.text()))
  await page.goto(origin + '/my/sticky-notes' + q)
  await page.waitForLoadState('networkidle')
  await page.screenshot({
    path:
      '/private/tmp/claude-501/s/563033503905/scratchpad/ev-page/' +
      name +
      '.png',
    fullPage: true,
  })
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth > innerWidth,
  )
  console.log(name, 'overflow', over, errs.slice(0, 3))
  await context.close()
}
await browser.close()
