'use client'

import { faceSizes, faceSrcset } from '../src/profile/face-size'

export function FaceImage(props: {
  src: string
  className?: string
  shown?: number
}) {
  const className = props.className || undefined
  return (
    <img
      data-cover=""
      className={className}
      src={props.src}
      srcset={props.shown === undefined ? undefined : faceSrcset(props.src)}
      sizes={props.shown === undefined ? undefined : faceSizes(props.shown)}
      alt=""
      loading="lazy"
      referrerpolicy="no-referrer"
    />
  )
}
