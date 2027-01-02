import { LEAVE_EVENT } from '../drops/leave-event'

export type PictureRefusal =
  | 'unsupported'
  | 'tooLarge'
  | 'unreadable'
  | 'tooWide'
  | 'cannotShrink'
export type PictureLimits = Readonly<{
  side: number
  aspect: number
  maxSide: number
  maxBytes: number
  noUpscale: boolean
  sniff: boolean
  /**
   * A smaller copy to send beside the picture, drawn from the same chosen
   * file, and the name of the form field it is sent in.
   */
  small?: Readonly<{ side: number; field: string }>
}>
type PreparedPicture =
  | { file: File; small: File | null; refusal?: never }
  | { refusal: PictureRefusal; file?: never; small?: never }

// The profile picture is shrunk in the browser and sent as soon as a file is
// chosen: the middle square of the picture, turned the way the browser shows
// it, drawn at the page's size and written as PNG (WebP cannot be written in
// Safari, and JPEG turns transparency black). Writing it anew leaves the
// original's metadata behind. A file that is not a PNG, JPEG or WebP, too
// large, unreadable, or too wide is not sent: the reason shows under the
// field, in the page's own words. The service keeps only such a PNG, so the
// field stays disabled where this script does not run or cannot shrink.
const PICTURE_TYPES = ['image/png', 'image/jpeg', 'image/webp']
export const canShrinkPictures = () =>
  typeof createImageBitmap === 'function' &&
  typeof DataTransfer === 'function' &&
  typeof HTMLCanvasElement.prototype.toBlob === 'function'
// The picture as the browser shows it. A browser that does not know the
// orientation option applies the picture's own orientation by default.
async function pictureBitmap(file: File) {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch (error) {
    if (!(error instanceof TypeError)) throw error
    return createImageBitmap(file)
  }
}
// The crop of the picture drawn at the given size and written as PNG, or
// null when the browser cannot.
async function drawnPng(
  bitmap: ImageBitmap,
  crop: Readonly<{ x: number; y: number; width: number; height: number }>,
  width: number,
  height: number,
): Promise<File | null> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) return null
  context.imageSmoothingQuality = 'high'
  context.drawImage(
    bitmap,
    crop.x,
    crop.y,
    crop.width,
    crop.height,
    0,
    0,
    width,
    height,
  )
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/png'),
  )
  return blob?.type === 'image/png'
    ? new File([blob], 'picture.png', { type: 'image/png' })
    : null
}
// The square PNG (and its small copy, where one is asked for), or the name
// of the reason it cannot be made.
async function squarePicture(
  file: File,
  limits: PictureLimits,
): Promise<PreparedPicture> {
  let bitmap
  try {
    bitmap = await pictureBitmap(file)
  } catch {
    return { refusal: 'unreadable' }
  }
  try {
    const { width, height } = bitmap
    if (width > limits.maxSide || height > limits.maxSide)
      return { refusal: 'tooWide' }
    // The middle of the picture in the shape asked for (width over height).
    const { aspect } = limits
    const cropWidth = width / height > aspect ? height * aspect : width
    const cropHeight = cropWidth / aspect
    const crop = {
      x: (width - cropWidth) / 2,
      y: (height - cropHeight) / 2,
      width: cropWidth,
      height: cropHeight,
    }
    const outWidth = limits.noUpscale
      ? Math.max(1, Math.min(limits.side, Math.round(cropWidth)))
      : limits.side
    const outHeight = Math.max(1, Math.round(outWidth / aspect))
    const picture = await drawnPng(bitmap, crop, outWidth, outHeight)
    if (!picture) return { refusal: 'cannotShrink' }
    if (!limits.small) return { file: picture, small: null }
    const side = limits.small.side
    const small = await drawnPng(
      bitmap,
      crop,
      side,
      Math.max(1, Math.round(side / aspect)),
    )
    return small ? { file: picture, small } : { refusal: 'cannotShrink' }
  } finally {
    bitmap.close()
  }
}
// Why a chosen file is not even read, or '' when it may be.
const pictureFileRefusal = (file: File, limits: PictureLimits) =>
  file.type !== '' && !PICTURE_TYPES.includes(file.type)
    ? 'unsupported'
    : file.size > limits.maxBytes
      ? 'tooLarge'
      : ''
// Whether the file's first bytes are those of a PNG, a JPEG or a WebP: what
// it is named and what type it claims are not trusted.
async function isPictureFile(file: File) {
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const at = (offset: number, bytes: readonly number[]) =>
    bytes.every((byte, index) => head[offset + index] === byte)
  return (
    at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) ||
    at(0, [0xff, 0xd8, 0xff]) ||
    (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50]))
  )
}
// With data-sniff, the bytes decide the type and the size is checked;
// without, the type the file claims, as before.
async function chosenFileRefusal(
  file: File,
  limits: PictureLimits,
): Promise<PictureRefusal | ''> {
  if (!limits.sniff) return pictureFileRefusal(file, limits)
  if (file.size > limits.maxBytes) return 'tooLarge'
  try {
    return (await isPictureFile(file)) ? '' : 'unsupported'
  } catch {
    return 'unreadable'
  }
}

export async function preparePicture(
  file: File,
  limits: PictureLimits,
): Promise<PreparedPicture> {
  const refusal = await chosenFileRefusal(file, limits)
  return refusal ? { refusal } : squarePicture(file, limits)
}

/** Puts one file in a file input, in place of what was chosen there. */
function fill(input: HTMLInputElement, file: File) {
  const files = new DataTransfer()
  files.items.add(file)
  input.files = files.files
}

/**
 * Submit only the re-encoded image using the input's own multipart form,
 * with its small copy in the form's file field of the given name.
 */
export function submitPicture(
  input: HTMLInputElement,
  file: File,
  small?: Readonly<{ field: string; file: File }>,
) {
  const form = input.form
  if (!form) throw new Error('Picture field has no form')
  fill(input, file)
  if (small) {
    const field = form.elements.namedItem(
      small.field,
    ) as HTMLInputElement | null
    if (field?.type !== 'file')
      throw new Error(`Picture form has no file field ${small.field}`)
    fill(field, small.file)
  }
  if (typeof form.requestSubmit === 'function') return form.requestSubmit()
  // An old browser sends it without asking the page, which may have words to save first.
  // It is not asked by a `submit` of our own: Firefox sends the form for that one, too.
  const leave = new Event(LEAVE_EVENT, { bubbles: true, cancelable: true })
  if (form.dispatchEvent(leave)) form.submit()
}

/** Only the current selection in a mounted field may submit or report a refusal. */
export function pictureSelection(
  limits: PictureLimits,
  show: (reason: PictureRefusal | null) => void,
) {
  let revision = 0
  const cancel = () => {
    revision++
  }
  async function choose(input: HTMLInputElement) {
    const selected = input.files?.[0]
    const current = ++revision
    show(null)
    if (!selected) return
    const active = () => current === revision && input.isConnected
    try {
      const prepared = await preparePicture(selected, limits)
      if (!active()) return
      if (prepared.file) {
        submitPicture(
          input,
          prepared.file,
          prepared.small && limits.small
            ? { field: limits.small.field, file: prepared.small }
            : undefined,
        )
        return
      }
      show(prepared.refusal)
    } catch {
      if (!active()) return
      show('cannotShrink')
    }
    input.value = ''
  }
  return { choose, cancel }
}
