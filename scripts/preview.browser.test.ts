import { openTestBrowser } from '../src/test-open-browser'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../src/test-platform'
import server from '../src/app/routes'
import { applyMigrations } from '../src/db/test-migrations'
import { sha256Hex } from '../src/exports/test-upload'
import { signIn, TEST_ORIGIN, testEnv } from '../src/publication/test-support'
const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
beforeAll(() => applyMigrations(env.DB))
afterAll(() => platform.dispose())

test('preview runs inline slides while blocking resource requests and parent access', async () => {
  const browser = await openTestBrowser()
  try {
    const page = await browser.newPage()
    const requests: string[] = []
    const authorHtml = `<!doctype html><html><head>
      <link rel="stylesheet" href="/probe-relative.css">
      <link rel="stylesheet" href="https://blocked.example/probe-external.css">
      <script src="/probe-relative.js"></script>
      <script src="https://blocked.example/probe-external.js"></script>
      <style>button { color: rgb(1, 2, 3); }</style>
      </head><body>
      <img src="/probe-relative.png"><img src="https://blocked.example/probe-external.png">
      <button id="counter">0</button><p id="isolation"></p><p id="network"></p>
      <script>
        document.querySelector('#counter').onclick = (event) => event.target.textContent++;
        try { parent.document.body.dataset.touched = 'yes'; }
        catch { document.querySelector('#isolation').textContent = 'blocked'; }
        Promise.all([
          fetch('/probe-relative-fetch').catch(() => {}),
          fetch('https://blocked.example/probe-external-fetch').catch(() => {})
        ]).then(() => document.querySelector('#network').textContent = 'done');
      </script></body></html>`
    const bytes = new TextEncoder().encode(authorHtml)
    const api = (path: string, init?: RequestInit) =>
      server.fetch(new Request(new URL(path, TEST_ORIGIN), init), env)
    const start = await api('/api/slides', {
      method: 'POST',
      headers: {
        Cookie: await signIn(env),
        Origin: TEST_ORIGIN,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        attempt: 'receipt-browser-test-001',
        entry: 'index.html',
        files: [
          {
            path: 'index.html',
            size: bytes.length,
            sha256: await sha256Hex(bytes),
          },
        ],
      }),
    })
    expect(start.status).toBe(201)
    const receipt = await start.json<{
      deploymentId: string
      credential: string
      files: { id: string }[]
    }>()
    const upload = '/api/uploads/' + receipt.deploymentId
    const headers = { Authorization: 'Bearer ' + receipt.credential }
    expect(
      (
        await api(upload + '/files/' + receipt.files[0]!.id, {
          method: 'PUT',
          headers,
          body: bytes,
        })
      ).status,
    ).toBe(200)
    expect(
      (await api(upload + '/finalize', { method: 'POST', headers })).status,
    ).toBe(200)
    await page.route('**/*', async (route) => {
      const req = route.request()
      const url = new URL(req.url())
      if (url.origin !== TEST_ORIGIN || url.pathname.includes('/probe-')) {
        requests.push(url.href)
        return route.abort()
      }
      const forwarded = await req.allHeaders()
      // The Miniflare asset proxy only recognizes its local hostname on module requests.
      if (url.pathname.startsWith('/components/')) delete forwarded.origin
      const response = await api(url.href, { headers: forwarded })
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: Buffer.from(await response.arrayBuffer()),
      })
    })
    await page.goto(
      TEST_ORIGIN + '/uploads/' + receipt.deploymentId + '?lang=en',
    )
    await page.locator('#credential').fill('invalid-test-credential')
    await page.locator('#receipt button[type=submit]').click()
    await expect
      .poll(() => page.locator('#result').textContent())
      .toContain('error')
    await page.evaluate(() => {
      const text = File.prototype.text
      File.prototype.text = function () {
        if (this.name !== 'slow.json') return text.call(this)
        return new Promise((resolve) =>
          window.addEventListener(
            'release-receipt',
            () =>
              resolve(
                JSON.stringify({
                  deploymentId: 'stale-id',
                  credential: 'stale-input',
                }),
              ),
            { once: true },
          ),
        )
      }
    })
    const file = page.locator('#receipt-file')
    await file.setInputFiles({
      name: 'slow.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{}'),
    })
    await file.setInputFiles([])
    await page.evaluate(() =>
      window.dispatchEvent(new Event('release-receipt')),
    )
    expect(await page.locator('#deployment').inputValue()).toBe(
      receipt.deploymentId,
    )
    await page.locator('#receipt-file').setInputFiles({
      name: 'receipt.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(receipt)),
    })
    await expect
      .poll(() => page.locator('#result').textContent())
      .toContain('ready')
    await page.locator('#preview').click()
    const frame = page.frameLocator('#slide-preview')
    await expect
      .poll(() => frame.locator('#network').textContent())
      .toBe('done')
    await expect
      .poll(() => frame.locator('#isolation').textContent())
      .toBe('blocked')
    await frame.locator('#counter').click()
    await expect.poll(() => frame.locator('#counter').textContent()).toBe('1')
    expect(
      await frame
        .locator('#counter')
        .evaluate((button) => getComputedStyle(button).color),
    ).toBe('rgb(1, 2, 3)')
    expect(await page.locator('body').getAttribute('data-touched')).toBeNull()
    await page.locator('#credential').fill('')
    expect(await page.locator('#slide-preview').isHidden()).toBe(true)
    expect(
      await page.locator('#slide-preview').getAttribute('srcdoc'),
    ).toBeNull()
    await page.locator('#preview').click()
    expect(await page.locator('#result').textContent()).toContain(
      'Enter the deployment ID',
    )
    expect(requests).toEqual([])
  } finally {
    await browser.close()
  }
}, 30000)
