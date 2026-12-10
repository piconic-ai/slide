import type { Child } from '../types'

export function NoticeBlock(props: {
  tone: 'success' | 'warning' | 'danger'
  role?: 'alert' | 'status' | 'note'
  stack?: boolean
  children?: Child
}) {
  const className =
    'notice-' + props.tone + (props.stack ? ' notice-stack' : '')
  return (
    <div className={className} role={props.role}>
      {props.children}
    </div>
  )
}
