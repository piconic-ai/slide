import { faceSizes, faceSrcset } from '../src/profile/face-size'

export function FaceImage(props: {
  src: string
  className?: string
  shown?: number
}) {
  const className = props.className || undefined
  const srcset = props.shown === undefined ? undefined : faceSrcset(props.src)
  const sizes = props.shown === undefined ? undefined : faceSizes(props.shown)
  return (
    <img
      data-cover=""
      className={className}
      src={props.src}
      srcset={srcset}
      sizes={sizes}
      alt=""
      loading="lazy"
      referrerpolicy="no-referrer"
    />
  )
}
