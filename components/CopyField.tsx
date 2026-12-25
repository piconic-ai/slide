'use client'

import { Input } from './ui/input'
import { Button } from './ui/button'
import { createSignal, onCleanup, onMount } from '@barefootjs/client'

export function CopyField(props: {
  id: string
  value: string
  label: string
  copied: string
}) {
  const [ready, setReady] = createSignal(false)
  const [copied, setCopied] = createSignal(false)
  let field: HTMLInputElement | undefined
  let generation = 0
  let resetTimer: ReturnType<typeof setTimeout> | undefined
  const reset = () => {
    ++generation
    clearTimeout(resetTimer)
    setCopied(false)
  }
  onMount(() => {
    window.addEventListener('pagehide', reset)
    setReady(true)
  })
  onCleanup(() => {
    window.removeEventListener('pagehide', reset)
    reset()
  })
  const copy = async () => {
    const input = field
    if (!input) return
    reset()
    const current = generation
    const value = input.value
    const active = () =>
      current === generation && input.isConnected && input.value === value
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      if (active()) {
        input.focus()
        input.select()
      }
      return
    }
    if (active()) {
      setCopied(true)
      resetTimer = setTimeout(reset, 2000)
    }
  }
  return (
    <div className="copy-row">
      <Input
        id={props.id}
        readonly
        value={props.value}
        ref={(element: HTMLInputElement) => {
          field = element
        }}
      />
      <Button
        type="button"
        variant="outline"
        hidden={!ready()}
        data-copied-now={copied() ? '' : undefined}
        onClick={copy}
      >
        <span className="copy-label">
          <span className="copy-idle">{props.label}</span>
          <span className="copy-done">{props.copied}</span>
        </span>
      </Button>
      <span role="status" className="visually-hidden">
        {copied() ? props.copied : ''}
      </span>
    </div>
  )
}
