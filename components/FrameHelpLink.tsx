import { frameHelpTarget } from '../src/help/frame-places'
import type { FramePlace } from '../src/help/frame-places'
import type { Lang } from '../src/site/i18n'

export function FrameHelpLink(props: { place: FramePlace; lang: Lang }) {
  const target = frameHelpTarget(props.place, props.lang)
  return (
    <p className="field-note">
      <a className="help-link" href={target.href}>
        {target.label}
      </a>
    </p>
  )
}
