import { frameMarkTarget } from '../src/help/frame-places'
import type { FrameMark } from '../src/help/frame-places'
import type { Lang } from '../src/site/i18n'

export function FrameHelpMark(props: { mark: FrameMark; lang: Lang }) {
  const target = frameMarkTarget(props.mark, props.lang)
  return (
    <a
      className="help-mark"
      href={target.href}
      aria-label={target.label}
      title={target.label}
    >
      <span aria-hidden="true">?</span>
    </a>
  )
}
