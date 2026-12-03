import type { Lang } from '../site/i18n'
import { editorSave } from './editor-save-client'

export function editorControls(root: HTMLElement) {
  return {
    box: root.querySelector<HTMLTextAreaElement>('textarea[name=body]')!,
    revision: root.querySelector<HTMLInputElement>('input[name=revision]')!,
    pane: root.querySelector<HTMLElement>('[data-article-pane]')!,
  }
}
type Fields = {
  box: Pick<HTMLTextAreaElement, 'value' | 'defaultValue'>
  revision: Pick<HTMLInputElement, 'value'>
  pane: Pick<HTMLElement, 'innerHTML'>
}
export function articleSaveFields({ box, revision }: Fields) {
  return new URLSearchParams({ body: box.value, revision: revision.value })
}

/** Own the listeners, preview and autosave for one mounted article editor. */
export function articleEditorSession(
  { box, revision, pane }: Fields,
  action: string,
  options: {
    lang: Lang
    stale: boolean
    unsaved: boolean
    say: (status: string) => void
    pending: (pending: boolean) => void
    write: () => Promise<unknown>
  },
) {
  const wide = window.matchMedia('(min-width: 1100px)')
  const saves = editorSave({
    ...options,
    initial: () => (options.unsaved ? null : box.defaultValue),
    body: () => box.value,
    accept(result) {
      revision.value = String(result.revision)
      options.pending(result.pending)
    },
  })
  let request: AbortController | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  function cancelPreview() {
    clearTimeout(timer)
    request?.abort()
    request = undefined
  }
  async function render() {
    const current = new AbortController()
    request = current
    try {
      const response = await window.fetch(action + '/render', {
        method: 'POST',
        body: new URLSearchParams({ body: box.value }),
        signal: current.signal,
      })
      if (!response.ok || current.signal.aborted) return
      const markup = await response.text()
      if (!current.signal.aborted && wide.matches) pane.innerHTML = markup
    } catch {
      // Keep the previous preview when a draft fetch is interrupted.
    } finally {
      if (request === current) request = undefined
    }
  }
  function changed() {
    saves.changed()
    cancelPreview()
    if (wide.matches) timer = setTimeout(render, 400)
  }
  function resized() {
    cancelPreview()
    if (wide.matches) void render()
  }
  saves.start()
  wide.addEventListener('change', resized)
  window.addEventListener('beforeunload', saves.warn)
  if (box.value !== box.defaultValue) changed()
  return {
    changed,
    submit: saves.submit,
    dispose() {
      cancelPreview()
      wide.removeEventListener('change', resized)
      window.removeEventListener('beforeunload', saves.warn)
      saves.dispose()
    },
  }
}
