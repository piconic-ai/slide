/** @jsxImportSource hono/jsx */
import { faceSizes, faceSrcset } from './face-size'

/**
 * The portrait overlays the initial; a missing image leaves the initial
 * visible. Where the face is shown small (`shown`, its CSS width in pixels),
 * the browser may load its small copy instead (F28-AC123).
 */
export const faceImage = (
  src: string,
  {
    className = '',
    shown,
  }: Readonly<{ className?: string; shown?: number }> = {},
) => (
  <img
    data-cover=""
    class={className || undefined}
    src={src}
    srcset={shown === undefined ? undefined : faceSrcset(src)}
    sizes={shown === undefined ? undefined : faceSizes(shown)}
    alt=""
    loading="lazy"
    referrerpolicy="no-referrer"
  />
)
