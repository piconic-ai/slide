import { createReadingLaunchQueue } from './reading-launch'

export const READING_LAUNCH_RETRY_MS = [1000, 3000, 9000] as const

export type ReadingPreviewLaunch = {
  mintPath: string
  deploymentId: string
  action: string
}

export async function mint(
  path: string,
  deploymentId: string,
): Promise<string | null> {
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ deploymentId }),
    })
    if (!response.ok) return null
    const body: unknown = await response.json()
    return body &&
      typeof body === 'object' &&
      'token' in body &&
      typeof body.token === 'string'
      ? body.token
      : null
  } catch {
    return null
  }
}

function submit(
  frame: HTMLIFrameElement,
  action: string,
  page: number,
  token: string,
) {
  const url = new URL(action)
  url.searchParams.set('page', String(page))
  const form = document.createElement('form')
  form.method = 'POST'
  form.target = frame.name
  form.action = url.href
  const input = document.createElement('input')
  input.type = 'hidden'
  input.name = 'token'
  input.value = token
  form.appendChild(input)
  document.body.appendChild(form)
  try {
    form.submit()
  } finally {
    form.remove()
  }
}

function schedule(callback: () => void, delayMs: number): () => void {
  const timer = setTimeout(callback, delayMs)
  return () => clearTimeout(timer)
}

const defaultPorts = { mint, submit, schedule }

export function observeReadingLaunches(
  pages: HTMLElement,
  launch: ReadingPreviewLaunch,
  overrides: Partial<typeof defaultPorts> = {},
): () => void {
  const ports = { ...defaultPorts, ...overrides }
  const root = pages.closest<HTMLElement>('.reading-screen') ?? pages
  type Entry = {
    frame: HTMLIFrameElement
    page: number
    failures: number
    cancelRetry?: () => void
  }
  const queue = createReadingLaunchQueue<Entry>()
  const known = new Map<HTMLIFrameElement, Entry>()
  let stopped = false
  let running = false
  function isCurrent(entry: Entry) {
    return (
      !stopped && root.contains(entry.frame) && known.get(entry.frame) === entry
    )
  }
  function retry(entry: Entry) {
    const delayMs = READING_LAUNCH_RETRY_MS[entry.failures++]
    if (delayMs === undefined) return
    entry.cancelRetry = ports.schedule(() => {
      if (!isCurrent(entry)) return
      delete entry.cancelRetry
      queue.enqueue(entry)
      void drain()
    }, delayMs)
  }
  async function drain() {
    if (running) return
    running = true
    try {
      let entry
      while (!stopped && (entry = queue.next())) {
        const { frame, page } = entry
        let token: string | null
        try {
          token = await ports.mint(launch.mintPath, launch.deploymentId)
        } catch {
          token = null
        }
        if (!isCurrent(entry)) {
          queue.fail(entry)
          continue
        }
        if (token === null) {
          queue.fail(entry)
          retry(entry)
          continue
        }
        try {
          ports.submit(frame, launch.action, page, token)
          frame.dataset.launched = ''
          queue.done(entry)
        } catch {
          queue.fail(entry)
        }
      }
    } finally {
      running = false
    }
  }
  const selector = 'iframe[data-launch-page]'
  function enqueue(frame: HTMLIFrameElement) {
    const value = frame.dataset.launchPage ?? ''
    if (
      known.has(frame) ||
      frame.dataset.launched !== undefined ||
      !/^[1-9][0-9]{0,3}$/.test(value) ||
      !root.contains(frame)
    )
      return
    const entry = { frame, page: Number(value), failures: 0 }
    known.set(frame, entry)
    queue.enqueue(entry)
  }
  function visit(node: Node, handle: (frame: HTMLIFrameElement) => void) {
    if (!(node instanceof Element)) return
    if (node instanceof HTMLIFrameElement && node.matches(selector))
      handle(node)
    for (const frame of node.querySelectorAll<HTMLIFrameElement>(selector))
      handle(frame)
  }
  function forget(frame: HTMLIFrameElement) {
    const entry = known.get(frame)
    if (!entry) return
    queue.forget(entry)
    known.delete(frame)
    entry.cancelRetry?.()
    delete frame.dataset.launched
  }
  const observer = new MutationObserver((records) => {
    if (stopped) return
    for (const record of records) {
      for (const node of record.removedNodes) visit(node, forget)
      for (const node of record.addedNodes) visit(node, enqueue)
    }
    void drain()
  })
  observer.observe(root, { childList: true, subtree: true })
  for (const frame of root.querySelectorAll<HTMLIFrameElement>(selector))
    enqueue(frame)
  void drain()
  return () => {
    stopped = true
    observer.disconnect()
    for (const entry of known.values()) entry.cancelRetry?.()
    known.clear()
  }
}
