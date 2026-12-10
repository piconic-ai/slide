import type { HelpAim } from '../src/help/aims'
import { helpArticlePath } from '../src/help/paths'
export function HelpArticleLink(props: {
  aim: HelpAim
  slug: string
  label: string
}) {
  const href = helpArticlePath(props.aim, props.slug)
  return (
    <a className="help-link" href={href}>
      {props.label}
    </a>
  )
}
