import { routeOf } from '@/zero/shared'
import { uploadResourcePolicy } from './content-policy'
import type { receiptText } from './receipt-text'

type Receipt = { deploymentId: string; credential: string }
export type ReceiptView =
  | { message: string; preview?: undefined }
  | { message: ''; preview: string }
type Controls = {
  deployment: Pick<HTMLInputElement, 'value'>
  credential: Pick<HTMLInputElement, 'value'>
  frame: Pick<HTMLIFrameElement, 'srcdoc' | 'removeAttribute'>
}

/** The component's fixed, server-rendered controls. */
export function receiptControls(
  root: Pick<ParentNode, 'querySelector'>,
): Controls {
  return {
    deployment: root.querySelector<HTMLInputElement>('#deployment')!,
    credential: root.querySelector<HTMLInputElement>('#credential')!,
    frame: root.querySelector<HTMLIFrameElement>('#slide-preview')!,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasCredentials(value: unknown): value is Receipt {
  if (!isRecord(value)) return false
  return (
    typeof value.deploymentId === 'string' &&
    !!value.deploymentId.trim() &&
    typeof value.credential === 'string' &&
    !!value.credential.trim()
  )
}

async function statusView(
  response: Response,
  id: string,
): Promise<ReceiptView> {
  const data = await response.json()
  if (!isRecord(data)) throw new Error('Invalid receipt response')
  const valid = response.ok
    ? data.deploymentId === id &&
      typeof data.state === 'string' &&
      Array.isArray(data.files)
    : typeof data.error === 'string'
  if (!valid) throw new Error('Invalid receipt response')
  return { message: JSON.stringify(data, null, 2) }
}

async function previewView(response: Response): Promise<ReceiptView> {
  const mediaType = response.headers
    .get('content-type')
    ?.split(';')[0]
    .trim()
    .toLowerCase()
  if (!response.ok || mediaType !== 'text/html')
    throw new Error('Preview unavailable')
  const html = await response.text()
  return {
    message: '',
    preview:
      '<!doctype html><meta http-equiv="Content-Security-Policy" content="' +
      uploadResourcePolicy +
      '">' +
      html,
  }
}

/** Each input change, file read or request supersedes the preceding interaction. */
export function receiptClient(
  text: (typeof receiptText)['en'],
  controls: () => Controls,
  render: (view: ReceiptView) => void,
  send: typeof fetch,
) {
  let current: AbortController | undefined
  function show(view: ReceiptView) {
    const { frame } = controls()
    if (view.preview === undefined) frame.removeAttribute('srcdoc')
    else frame.srcdoc = view.preview
    render(view)
  }
  const cancel = () => current?.abort()
  const reset = () => {
    cancel()
    show({ message: text.prompt })
  }
  const start = () => {
    cancel()
    current = new AbortController()
    return current.signal
  }
  async function request(kind: 'status' | 'preview') {
    const { deployment, credential } = controls()
    const receipt = {
      deploymentId: deployment.value,
      credential: credential.value,
    }
    if (!hasCredentials(receipt)) return reset()
    const signal = start()
    show({ message: text.script.checking })
    const id = receipt.deploymentId
    const status = kind === 'status'
    const path = status
      ? routeOf('GET /api/uploads/:id', { params: { id } })
      : routeOf('GET /api/uploads/:id/content/*', {
          params: { id, '*': 'index.html' },
        })
    try {
      const response = await send(path, {
        headers: { Authorization: 'Bearer ' + receipt.credential },
        cache: 'no-store',
        signal,
      })
      const view = status
        ? await statusView(response, receipt.deploymentId)
        : await previewView(response)
      if (!signal.aborted) show(view)
    } catch {
      if (!signal.aborted)
        show({
          message: status ? text.script.offline : text.script.previewFailed,
        })
    }
  }
  async function loadFile(file: Pick<File, 'text'> | undefined) {
    if (!file) return reset()
    const signal = start()
    show({ message: text.prompt })
    try {
      const receipt: unknown = JSON.parse(await file.text())
      if (signal.aborted) return
      if (!hasCredentials(receipt)) throw new Error('Invalid receipt')
      const { deployment, credential } = controls()
      deployment.value = receipt.deploymentId
      credential.value = receipt.credential
      await request('status')
    } catch {
      if (!signal.aborted) show({ message: text.script.badReceipt })
    }
  }
  return { cancel, reset, request, loadFile }
}
