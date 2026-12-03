'use client'

import { createSignal, onCleanup } from '@barefootjs/client'
import { receiptText } from '../src/uploads/receipt-text'
import { uploadResourcePolicy } from '../src/uploads/content-policy'
import type { Lang } from '../src/site/i18n'

/** Bearer credentials are used only in a request header, never in a URL or query cache. */
export function UploadReceipt(props: { lang: Lang; deployment: string }) {
  const text = receiptText[props.lang]
  const [result, setResult] = createSignal(text.prompt)
  const [preview, setPreview] = createSignal(false)
  let frame: HTMLIFrameElement
  let id: HTMLInputElement
  let credential: HTMLInputElement
  let current: AbortController | undefined

  const reset = () => {
    current?.abort()
    setResult(text.prompt)
    frame.removeAttribute('srcdoc')
    setPreview(false)
  }
  onCleanup(() => current?.abort())
  const start = () => {
    reset()
    current = new AbortController()
    return current.signal
  }
  const request = async (kind: 'status' | 'preview') => {
    const signal = start()
    const status = kind === 'status'
    setResult(text.script.checking)
    try {
      const path = '/api/uploads/' + encodeURIComponent(id.value)
      const response = await fetch(
        status ? path : path + '/content/index.html',
        {
          headers: { Authorization: 'Bearer ' + credential.value },
          cache: 'no-store',
          signal,
        },
      )
      if (status) {
        const data: unknown = await response.json()
        if (!signal.aborted) setResult(JSON.stringify(data, null, 2))
      } else {
        if (!response.ok) throw new Error('Preview unavailable')
        const html = await response.text()
        if (!signal.aborted) {
          frame.srcdoc =
            '<!doctype html><meta http-equiv="Content-Security-Policy" content="' +
            uploadResourcePolicy +
            '">' +
            html
          setPreview(true)
          setResult('')
        }
      }
    } catch {
      if (!signal.aborted)
        setResult(status ? text.script.offline : text.script.previewFailed)
    }
  }
  const loadFile = async (event: Event) => {
    const file = (event.currentTarget as HTMLInputElement).files?.[0]
    const signal = start()
    if (!file) return
    try {
      const receipt = JSON.parse(await file.text())
      if (signal.aborted) return
      if (
        typeof receipt?.deploymentId !== 'string' ||
        typeof receipt.credential !== 'string' ||
        !receipt.deploymentId ||
        !receipt.credential
      )
        throw new Error('Invalid receipt')
      id.value = receipt.deploymentId
      credential.value = receipt.credential
      await request('status')
    } catch {
      if (!signal.aborted) setResult(text.script.badReceipt)
    }
  }
  return (
    <div className="upload-receipt">
      <label for="receipt-file">{text.receiptFile}</label>
      <input
        id="receipt-file"
        type="file"
        accept="application/json"
        onChange={loadFile}
      />
      <form
        id="receipt"
        onSubmit={(e: SubmitEvent) => {
          e.preventDefault()
          void request('status')
        }}
      >
        <label for="deployment">Deployment ID</label>
        <input
          id="deployment"
          className="text-input"
          required
          autocomplete="off"
          value={props.deployment}
          ref={(el: HTMLInputElement) => {
            id = el
          }}
          onInput={reset}
        />
        <label for="credential">{text.credential}</label>
        <input
          id="credential"
          className="text-input"
          type="password"
          required
          autocomplete="off"
          ref={(el: HTMLInputElement) => {
            credential = el
          }}
          onInput={reset}
        />
        <button type="submit" className="button-primary">
          {text.check}
        </button>
        <button
          type="button"
          className="button-secondary"
          id="preview"
          onClick={() => void request('preview')}
        >
          {text.preview}
        </button>
      </form>
      <p>{text.credentialNote}</p>
      <pre className="code-block" id="result" role="status">
        {result()}
      </pre>
      <iframe
        id="slide-preview"
        title={text.previewTitle}
        sandbox="allow-scripts"
        referrerpolicy="no-referrer"
        hidden={!preview()}
        ref={(el: HTMLElement) => {
          if (el instanceof HTMLIFrameElement) frame = el
        }}
      ></iframe>
      <p>{text.previewNote}</p>
    </div>
  )
}
