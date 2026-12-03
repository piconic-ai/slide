/** @jsxImportSource hono/jsx */
/** The portrait overlays the initial; a missing image leaves the initial visible. */
export const faceImage = (src: string, className = '') => (
  <img
    data-cover=""
    class={className || undefined}
    src={src}
    alt=""
    loading="lazy"
    referrerpolicy="no-referrer"
  />
)
