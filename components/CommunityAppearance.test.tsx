import { createRoot } from '@barefootjs/client'
import { expect, test } from 'vitest'
import { CommunityAppearance } from './CommunityAppearance'
import { CommunityDeleteForm } from './CommunityDeleteForm'
import type { CommunityPicture } from './CommunityPictureField'

const picture = (image: CommunityPicture['image']): CommunityPicture => ({
  image,
  limits: {
    side: 64,
    maxSide: 1600,
    aspect: 1,
    maxBytes: 1024,
    noUpscale: true,
    sniff: true,
  },
  label: 'Choose',
  reset: null,
  note: 'PNG, JPEG or WebP',
  noScript: 'Enable JavaScript to change the image',
  errors: {
    unsupported: 'Unsupported file',
    tooLarge: 'Too large',
    unreadable: 'Unreadable',
    tooWide: 'Too wide',
    cannotShrink: 'Resizing is unavailable',
  },
})
const props: Parameters<typeof CommunityAppearance>[0] = {
  selected: null,
  saved: 'red',
  options: [
    { value: 'red', label: 'Red', tone: 'white' },
    { value: 'orange', label: 'Orange', tone: 'black' },
  ],
  colorsLabel: 'Color',
  colorsNote: 'Pick a color',
  colorsError: 'Choose an available color',
  logoLabel: 'Logo',
  logoUrl: null,
  initial: 'S',
  logo: picture('logo'),
  coverLabel: 'Cover',
  coverAlt: 'Default cover',
  coverUrl: null,
  shades: ['', '-dark', '-light'],
  cover: picture('cover'),
}

test('Given an invalid color submission and no image conversion APIs, When drawing the controls, Then the saved color previews the cover, the initial has none, and the unavailable upload is explained', () => {
  createRoot((dispose) => {
    const html = CommunityAppearance(props).toString()
    expect(html).toContain('class="community-logo community-logo-48"')
    expect(html).toContain('tone-red-dark')
    expect(html).toContain('Choose an available color')
    expect(html).toContain(
      'aria-describedby="community-color-note community-color-error"',
    )
    expect(html).toContain('Resizing is unavailable')
    expect(html.match(/type="file"[^>]*disabled/g)).toHaveLength(2)
    expect(html).not.toContain('checked=""')
    dispose()
  })
})

test('Given saved images and a chosen color, When drawing the controls, Then the images, selected radio and both remove forms are available', () => {
  createRoot((dispose) => {
    const html = CommunityAppearance({
      ...props,
      selected: 'orange',
      colorsError: null,
      logoUrl: '/logo.png',
      coverUrl: '/cover.png',
      logo: { ...props.logo, reset: 'Remove logo' },
      cover: { ...props.cover, reset: 'Remove cover' },
    }).toString()
    expect(html).toMatch(/value="orange"[^>]*checked/)
    expect(html).toContain('src="/logo.png"')
    expect(html).toContain('src="/cover.png"')
    expect(html).toContain('form="community-logo-remove-form"')
    expect(html).toContain('form="community-cover-remove-form"')
    expect(html).not.toContain('community-color-error')
    dispose()
  })
})

test('Given the deletion form before a handle is entered, When opening the page, Then its native POST requires confirmation and its submit button is disabled', () => {
  const html = CommunityDeleteForm({
    action: '/community/delete',
    handle: 'slides',
    label: 'Confirm handle',
    submit: 'Delete',
  }).toString()
  expect(html).toContain('method="post"')
  expect(html).toMatch(/name="confirm"[^>]*required/)
  expect(html).toMatch(/type="submit"[^>]*disabled/)
})
