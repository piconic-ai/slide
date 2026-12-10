import { isoOf } from '../src/operator/operator-time'

export function TimeTag(props: { seconds: number | null; none?: string }) {
  const datetime = props.seconds === null ? null : isoOf(props.seconds)
  const none = props.none ?? 'まだありません'
  return (
    <>
      {datetime === null ? none : <time datetime={datetime}>{datetime}</time>}
    </>
  )
}
