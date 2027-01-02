import { afterEach, expect, test, vi } from 'vitest'
import { LEAVE_EVENT } from '../drops/leave-event'
import {
  canShrinkPictures,
  preparePicture,
  pictureSelection,
  submitPicture,
  type PictureLimits,
} from './picture-client'

const limits: PictureLimits = {
  side: 64,
  aspect: 1,
  maxSide: 1600,
  maxBytes: 64,
  noUpscale: true,
  sniff: true,
}
const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const jpeg = [0xff, 0xd8, 0xff]
const webp = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]
const picture = (bytes = png, type = '') =>
  new File([Uint8Array.from(bytes)], 'original', { type })

afterEach(() => vi.unstubAllGlobals())

function imagePlatform(width = 100, height = 100) {
  const bitmap = { width, height, close: vi.fn() }
  const decode = vi.fn().mockResolvedValue(bitmap)
  const context = { drawImage: vi.fn(), imageSmoothingQuality: '' }
  const encoded = new Blob(['redrawn pixels'], { type: 'image/png' })
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn().mockReturnValue(context),
    toBlob: vi.fn((done: BlobCallback) => done(encoded)),
  }
  vi.stubGlobal('createImageBitmap', decode)
  vi.stubGlobal('document', { createElement: () => canvas })
  return { bitmap, decode, context, canvas, encoded }
}

test.each([
  ['PNG', png, 160, 80, 1, true, [40, 0, 80, 80], [64, 64]],
  ['JPEG', jpeg, 40, 25, 4, true, [0, 7.5, 40, 10], [40, 10]],
  ['WebP', webp, 32, 20, 1, false, [6, 0, 20, 20], [64, 64]],
] as const)(
  'Given %s bytes, When an image is prepared, Then the centered crop becomes a fresh PNG at the requested size',
  async (_, bytes, width, height, aspect, noUpscale, crop, size) => {
    const { bitmap, context, canvas, encoded } = imagePlatform(width, height)
    const result = await preparePicture(picture([...bytes], 'text/plain'), {
      ...limits,
      aspect,
      noUpscale,
    })
    expect(context.drawImage).toHaveBeenCalledWith(
      bitmap,
      ...crop,
      0,
      0,
      ...size,
    )
    expect([canvas.width, canvas.height]).toEqual(size)
    expect(result.file).toMatchObject({
      name: 'picture.png',
      type: 'image/png',
    })
    expect(await result.file?.text()).toBe(await encoded.text())
    expect(bitmap.close).toHaveBeenCalledOnce()
  },
)

test('Given a forged signature, excessive bytes, or an unreadable file, When sniffing it, Then no decoding starts', async () => {
  const { decode } = imagePlatform()
  const unreadable = picture()
  vi.spyOn(unreadable, 'slice').mockImplementation(() => {
    throw new Error('read failed')
  })
  for (const [file, refusal] of [
    [picture([1, 2], 'image/png'), 'unsupported'],
    [picture(webp.slice(0, 11)), 'unsupported'],
    [picture(Array(65).fill(0)), 'tooLarge'],
    [unreadable, 'unreadable'],
  ] as const) {
    expect(await preparePicture(file, limits)).toEqual({ refusal })
  }
  expect(decode).not.toHaveBeenCalled()
})

test('Given a profile picture selected by MIME type, When checking limits, Then its claimed type and byte limit decide whether decoding starts', async () => {
  const { decode } = imagePlatform()
  const profile = { ...limits, sniff: false }
  expect(await preparePicture(picture(png, 'image/gif'), profile)).toEqual({
    refusal: 'unsupported',
  })
  expect(await preparePicture(picture(Array(65).fill(0)), profile)).toEqual({
    refusal: 'tooLarge',
  })
  expect(decode).not.toHaveBeenCalled()
  for (const type of ['', 'image/jpeg']) {
    expect(
      (await preparePicture(picture(Array(64).fill(0), type), profile)).file
        ?.type,
    ).toBe('image/png')
  }
})

test('Given a decoder without orientation options, When preparing a picture, Then decoding falls back to its default orientation', async () => {
  const { decode } = imagePlatform(1600, 1)
  decode.mockRejectedValueOnce(new TypeError('options unsupported'))
  const image = picture()
  expect((await preparePicture(image, limits)).file).toBeDefined()
  expect(decode.mock.calls).toEqual([
    [image, { imageOrientation: 'from-image' }],
    [image],
  ])
  decode.mockRejectedValueOnce(new Error('corrupt'))
  expect(await preparePicture(image, limits)).toEqual({ refusal: 'unreadable' })
  expect(decode).toHaveBeenCalledTimes(3)
})

test.each([
  [1601, 1],
  [1, 1601],
])(
  'Given a %i by %i bitmap, When the side is over the limit, Then it is closed without drawing',
  async (w, h) => {
    const { bitmap, context } = imagePlatform(w, h)
    expect(await preparePicture(picture(), limits)).toEqual({
      refusal: 'tooWide',
    })
    expect(context.drawImage).not.toHaveBeenCalled()
    expect(bitmap.close).toHaveBeenCalledOnce()
  },
)

test('Given an unavailable canvas or unsuccessful PNG encoding, When preparing an image, Then it is refused and its bitmap is released', async () => {
  const { bitmap, canvas } = imagePlatform()
  canvas.getContext.mockReturnValueOnce(null)
  for (const blob of [null, new Blob([], { type: 'image/jpeg' })]) {
    canvas.toBlob.mockImplementationOnce((done) => done(blob))
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    expect(await preparePicture(picture(), limits)).toEqual({
      refusal: 'cannotShrink',
    })
  }
  expect(bitmap.close).toHaveBeenCalledTimes(3)
})

test('F28-AC120: Given limits that ask for a small copy, When a picture is prepared, Then the same centred crop is also drawn at the small size and both are PNGs', async () => {
  const { bitmap, context, canvas } = imagePlatform(160, 80)
  const sizes: number[][] = []
  canvas.toBlob.mockImplementation((done: BlobCallback) => {
    sizes.push([canvas.width, canvas.height])
    done(new Blob([`${canvas.width}`], { type: 'image/png' }))
  })
  const result = await preparePicture(picture(), {
    ...limits,
    small: { side: 24, field: 'picture_small' },
  })
  expect(sizes).toEqual([
    [64, 64],
    [24, 24],
  ])
  expect(context.drawImage.mock.calls).toEqual([
    [bitmap, 40, 0, 80, 80, 0, 0, 64, 64],
    [bitmap, 40, 0, 80, 80, 0, 0, 24, 24],
  ])
  expect(await result.file?.text()).toBe('64')
  expect(await result.small?.text()).toBe('24')
  expect(result.small?.type).toBe('image/png')
  expect(bitmap.close).toHaveBeenCalledOnce()
})

test('F28-AC120: Given limits without a small copy, When a picture is prepared, Then one PNG is drawn and there is no small copy', async () => {
  const { canvas } = imagePlatform()
  const result = await preparePicture(picture(), limits)
  expect(result.small).toBeNull()
  expect(canvas.toBlob).toHaveBeenCalledOnce()
})

test('F28-AC120: Given the small copy cannot be written, When a picture is prepared, Then neither is sent and the reason is that the browser cannot shrink', async () => {
  const { canvas, bitmap } = imagePlatform()
  canvas.toBlob
    .mockImplementationOnce((done: BlobCallback) =>
      done(new Blob(['x'], { type: 'image/png' })),
    )
    .mockImplementationOnce((done: BlobCallback) => done(null))
  expect(
    await preparePicture(picture(), {
      ...limits,
      small: { side: 24, field: 'picture_small' },
    }),
  ).toEqual({ refusal: 'cannotShrink' })
  expect(bitmap.close).toHaveBeenCalledOnce()
})

class Transfer {
  files: File[] = []
  items = { add: (file: File) => this.files.push(file) }
}

test('Given the image platform APIs, When checking availability, Then all three operations must exist', () => {
  vi.stubGlobal('createImageBitmap', undefined)
  expect(canShrinkPictures()).toBe(false)
  vi.stubGlobal('createImageBitmap', () => {})
  vi.stubGlobal('DataTransfer', undefined)
  expect(canShrinkPictures()).toBe(false)
  vi.stubGlobal('DataTransfer', Transfer)
  vi.stubGlobal('HTMLCanvasElement', class {})
  expect(canShrinkPictures()).toBe(false)
  vi.stubGlobal(
    'HTMLCanvasElement',
    class {
      toBlob() {}
    },
  )
  expect(canShrinkPictures()).toBe(true)
})

test('Given a prepared image, When submitting it, Then only the replacement file is in the associated form', () => {
  vi.stubGlobal('DataTransfer', Transfer)
  const file = picture()
  const submit = vi.fn()
  const requestSubmit = vi.fn()
  const old = Object.assign(new EventTarget(), { submit })
  for (const form of [{ requestSubmit, submit }, old]) {
    const input = {
      files: [picture(jpeg)],
      form,
    } as unknown as HTMLInputElement
    submitPicture(input, file)
    expect(Array.from(input.files ?? [])).toEqual([file])
  }
  expect(requestSubmit).toHaveBeenCalledOnce()
  expect(submit).toHaveBeenCalledOnce()
  // The page is asked first in an old browser, too: it may have words to save (F28-AC129).
  old.addEventListener(LEAVE_EVENT, (event) => event.preventDefault())
  submitPicture({ files: [], form: old } as unknown as HTMLInputElement, file)
  expect(submit).toHaveBeenCalledOnce()
  expect(() => submitPicture({ form: null } as HTMLInputElement, file)).toThrow(
    'no form',
  )
})

test('F28-AC120: Given a prepared picture and its small copy, When submitting them, Then the copy is in the form’s small file field and the form is sent once', () => {
  vi.stubGlobal('DataTransfer', Transfer)
  const file = picture()
  const small = picture(jpeg)
  const smallField = { type: 'file', files: [] as File[] }
  const form = {
    requestSubmit: vi.fn(),
    elements: {
      namedItem: (name: string) =>
        name === 'picture_small' ? smallField : null,
    },
  }
  const input = { files: [], form } as unknown as HTMLInputElement
  submitPicture(input, file, { field: 'picture_small', file: small })
  expect(Array.from(input.files ?? [])).toEqual([file])
  expect(smallField.files).toEqual([small])
  expect(form.requestSubmit).toHaveBeenCalledOnce()
  expect(() =>
    submitPicture(input, file, { field: 'missing', file: small }),
  ).toThrow('no file field missing')
})

function imageField() {
  vi.stubGlobal('DataTransfer', Transfer)
  const show = vi.fn()
  const selection = pictureSelection(limits, show)
  const form = { requestSubmit: vi.fn() }
  const field = {
    files: [picture()],
    value: 'local path',
    isConnected: true,
    form,
  }
  const choose = () => selection.choose(field as unknown as HTMLInputElement)
  return { field, choose, cancel: selection.cancel, show, form }
}

test('Given a mounted field, When preparation or submission fails, Then the reason is shown and the selection can be retried', async () => {
  imagePlatform()
  const { field, choose, show, form } = imageField()
  field.files = [picture([0])]
  await choose()
  expect(show).toHaveBeenLastCalledWith('unsupported')
  expect(field.value).toBe('')
  field.files = [picture()]
  form.requestSubmit.mockImplementationOnce(() => {
    throw new Error('form unavailable')
  })
  await choose()
  expect(show).toHaveBeenLastCalledWith('cannotShrink')
  field.files = [picture()]
  await choose()
  expect(show).toHaveBeenLastCalledWith(null)
  expect(form.requestSubmit).toHaveBeenCalledTimes(2)
  expect(field.files[0].name).toBe('picture.png')
})

test.each(['replaced', 'cleared', 'unmounted', 'disconnected'] as const)(
  'Given a slow selection, When it is %s, Then neither success nor failure touches the field',
  async (change) => {
    const { decode, canvas, bitmap } = imagePlatform()
    const { field, choose, cancel, show, form } = imageField()
    const first = Promise.withResolvers<typeof bitmap>()
    decode.mockReturnValueOnce(first.promise)
    const pending = choose()
    await vi.waitFor(() => expect(decode).toHaveBeenCalledOnce())
    if (change === 'replaced') {
      field.files = [picture(jpeg)]
      await choose()
    } else if (change === 'cleared') {
      field.files = []
      await choose()
    } else if (change === 'unmounted') cancel()
    else field.isConnected = false
    const messages = show.mock.calls.length
    if (change === 'cleared' || change === 'unmounted') {
      canvas.getContext.mockImplementationOnce(() => {
        throw new Error('canvas lost')
      })
    }
    first.resolve(bitmap)
    await pending
    expect(show).toHaveBeenCalledTimes(messages)
    expect(form.requestSubmit).toHaveBeenCalledTimes(
      change === 'replaced' ? 1 : 0,
    )
    expect(field.value).toBe('local path')
  },
)
