import { createReadingLaunchQueue } from './reading-launch'

export type ReadingPreviewLaunch = {
  mintPath: string
  deploymentId: string
  action: string
}

async function mint(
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

export function observeReadingLaunches(
  pages: HTMLElement,
  launch: ReadingPreviewLaunch,
  ports = { mint, submit },
): () => void {
  const root = pages.closest<HTMLElement>('.reading-screen') ?? pages
  type Entry = { frame: HTMLIFrameElement; page: number }
  const queue = createReadingLaunchQueue<Entry>()
  const known = new Map<HTMLIFrameElement, Entry>()
  let stopped = false
  let running = false
  async function drain() {
    if (running) return
    running = true
    try {
      let entry
      while (!stopped && (entry = queue.next())) {
        const { frame, page } = entry
        try {
          const token = await ports.mint(launch.mintPath, launch.deploymentId)
          if (
            token === null ||
            stopped ||
            !root.contains(frame) ||
            known.get(frame) !== entry
          ) {
            queue.fail(entry)
            continue
          }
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
    const entry = { frame, page: Number(value) }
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
  }
}
