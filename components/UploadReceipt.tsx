'use client'

import { Button } from './ui/button'
import { createSignal, onCleanup } from '@barefootjs/client'
import { receiptText } from '../src/uploads/receipt-text'
import {
  receiptClient,
  receiptControls,
  type ReceiptView,
} from '../src/uploads/receipt-client'
import type { Lang } from '../src/site/i18n'

/** Bearer credentials are used only in a request header, never in a URL or query cache. */
export function UploadReceipt(props: { lang: Lang; deployment: string }) {
  const text = receiptText[props.lang]
  const [view, setView] = createSignal<ReceiptView>({ message: text.prompt })
  let root: HTMLElement | undefined
  const client = receiptClient(
    text,
    () => receiptControls(root ?? document),
    setView,
    (url, options) => fetch(url, options),
  )
  onCleanup(() => client.cancel())
  return (
    <div
      className="upload-receipt"
      ref={(el: HTMLElement) => {
        root = el
      }}
    >
      <label for="receipt-file">{text.receiptFile}</label>
      <input
        id="receipt-file"
        type="file"
        accept="application/json"
        onChange={(event: Event) =>
          void client.loadFile(
            (event.currentTarget as HTMLInputElement).files?.[0],
          )
        }
      />
      <form
        id="receipt"
        onSubmit={(e: SubmitEvent) => {
          e.preventDefault()
          void client.request('status')
        }}
      >
        <label for="deployment">Deployment ID</label>
        <input
          id="deployment"
          className="text-input"
          required
          autocomplete="off"
          value={props.deployment}
          onInput={() => client.reset()}
        />
        <label for="credential">{text.credential}</label>
        <input
          id="credential"
          className="text-input"
          type="password"
          required
          autocomplete="off"
          onInput={() => client.reset()}
        />
        <Button type="submit">{text.check}</Button>
        <Button
          type="button"
          variant="outline"
          id="preview"
          onClick={() => void client.request('preview')}
        >
          {text.preview}
        </Button>
      </form>
      <p>{text.credentialNote}</p>
      <pre className="code-block" id="result" role="status">
        {view().message}
      </pre>
      <iframe
        id="slide-preview"
        title={text.previewTitle}
        sandbox="allow-scripts"
        referrerpolicy="no-referrer"
        hidden={view().preview === undefined}
      ></iframe>
      <p>{text.previewNote}</p>
    </div>
  )
}
