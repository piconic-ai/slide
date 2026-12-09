import {
  holdTotal,
  pageAtFraction,
  pageNavState,
  seekKeyTarget,
  type PageNavState,
} from './page-nav'

const TOTAL_GRACE_MS = 400
const RELEASE_MS = 800

interface PageNavDeps<Timer> {
  read(): { page: number | null; total: string | undefined }
  state(): PageNavState
  setState(state: PageNavState): void
  setPreview(fraction: number | null): void
  open(page: number): void
  schedule(callback: () => void, delay: number): Timer
  cancel(timer: Timer | undefined): void
}

export function createPageNavController<Timer>(deps: PageNavDeps<Timer>) {
  let dragging = false
  let settle: Timer | undefined
  let release: Timer | undefined

  function update() {
    const { page, total } = deps.read()
    const next = pageNavState(page, total)
    deps.cancel(settle)
    const shown = holdTotal(deps.state(), next)
    deps.setState(shown)
    if (shown !== next)
      settle = deps.schedule(() => deps.setState(next), TOTAL_GRACE_MS)
    if (!dragging) deps.setPreview(null)
  }

  return {
    update,
    down(fraction: number) {
      dragging = true
      deps.cancel(release)
      deps.setPreview(fraction)
    },
    move(fraction: number) {
      if (dragging) deps.setPreview(fraction)
    },
    up(fraction: number) {
      dragging = false
      const state = deps.state()
      if (state.kind !== 'seek') return deps.setPreview(null)
      deps.open(pageAtFraction(fraction, state.total))
      release = deps.schedule(() => deps.setPreview(null), RELEASE_MS)
    },
    cancel() {
      dragging = false
      deps.setPreview(null)
    },
    key(
      key: string,
      modifiers: { altKey: boolean; ctrlKey: boolean; metaKey: boolean },
    ) {
      const state = deps.state()
      if (
        state.kind !== 'seek' ||
        modifiers.altKey ||
        modifiers.ctrlKey ||
        modifiers.metaKey
      )
        return false
      const target = seekKeyTarget(key, state.page, state.total)
      if (target === null) return false
      deps.open(target)
      return true
    },
    dispose() {
      deps.cancel(settle)
      deps.cancel(release)
    },
  }
}
