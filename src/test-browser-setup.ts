import { vi } from 'vitest'

/**
 * What a test's `BROWSER` stand-in provides in place of a real browser: the
 * answer to a shot (a non-OK answer is a failed shot), and counts of how
 * many browsers were opened and closed.
 */
export type FakeBrowserBinding = {
  shoot: (options: { url: string }) => Response | Promise<Response>
  /** Opening a browser fails, as when the account's limit is reached. */
  launchFails?: boolean
  /** Closing the browser fails. */
  closeFails?: boolean
  requests?: Array<{
    url: string
    method?: string
    headers?: Record<string, string>
    navigation?: boolean
    mainFrame?: boolean
  }>
  continued?: string[]
  responded?: Array<{
    url: string
    body: string
    headers?: Record<string, string>
  }>
  evaluate?: (question: unknown) => Promise<unknown>
  aborted?: string[]
  opened?: number
  closed?: number
  /** The viewport, load options and screenshot options the browser was given. */
  seen?: {
    onDialog?: (dialog: { dismiss: () => Promise<void> }) => void
    interception?: boolean
    bypassServiceWorker?: boolean
    viewport?: unknown
    goto?: unknown
    screenshot?: unknown
  }
}

// A real browser drawing a deck is checked after a deploy, and locally with
// verify-slide; tests stand in for it so they run anywhere.
vi.mock('@cloudflare/puppeteer', () => ({
  default: {
    launch: async (binding: FakeBrowserBinding) => {
      if (binding.launchFails) throw new Error('429 too many browsers')
      binding.opened = (binding.opened ?? 0) + 1
      const mainFrame = { parentFrame: () => null }
      const child = { parentFrame: () => mainFrame }
      let onRequest:
        | ((request: {
            url(): string
            method(): string
            headers(): Record<string, string>
            isNavigationRequest(): boolean
            frame(): object
            isInterceptResolutionHandled(): boolean
            continue(): Promise<void>
            respond(response: {
              body: string
              headers?: Record<string, string>
            }): Promise<void>
            abort(): Promise<void>
          }) => unknown)
        | undefined
      let url = ''
      const seen: NonNullable<FakeBrowserBinding['seen']> = (binding.seen = {})
      return {
        pages: async () => [],
        newPage: async () => ({
          on: (event: string, handler: never) => {
            if (event === 'request') onRequest = handler
            if (event === 'dialog') seen.onDialog = handler
          },
          mainFrame: () => mainFrame,
          evaluate: (_fn: unknown, question: unknown) =>
            binding.evaluate?.(question),
          setBypassServiceWorker: async (flag: boolean) => {
            seen.bypassServiceWorker = flag
          },
          setRequestInterception: async (flag: boolean) => {
            seen.interception = flag
          },
          setViewport: async (viewport: unknown) => {
            seen.viewport = viewport
          },
          goto: async (target: string, options: unknown) => {
            url = target
            seen.goto = options
            for (const request of binding.requests ?? []) {
              await onRequest?.({
                url: () => request.url,
                method: () => request.method ?? 'GET',
                headers: () => request.headers ?? {},
                isNavigationRequest: () => request.navigation ?? false,
                frame: () => (request.mainFrame ? mainFrame : child),
                isInterceptResolutionHandled: () => false,
                respond: async ({ body, headers }) => {
                  ;(binding.responded ??= []).push({
                    url: request.url,
                    body,
                    headers,
                  })
                },
                continue: async () => {
                  ;(binding.continued ??= []).push(request.url)
                },
                abort: async () => {
                  ;(binding.aborted ??= []).push(request.url)
                },
              })
            }
          },
          screenshot: async (options: unknown) => {
            seen.screenshot = options
            const answer = await binding.shoot({ url })
            if (!answer.ok) throw new Error(`shot failed: ${answer.status}`)
            return new Uint8Array(await answer.arrayBuffer())
          },
        }),
        close: async () => {
          binding.closed = (binding.closed ?? 0) + 1
          if (binding.closeFails) throw new Error('session already gone')
        },
      }
    },
  },
}))
