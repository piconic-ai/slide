import { createRoot } from '@barefootjs/client'
import { expect, test } from 'vitest'
import { withoutBfMarks } from '../src/site/test-bf-marks'
import {
  CommunityPictureField,
  type CommunityPicture,
} from './CommunityPictureField'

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

test('Given no image conversion APIs, When drawing the controls, Then the initial shows and the unavailable upload is explained', () => {
  createRoot((dispose) => {
    const html =
      CommunityPictureField({
        field: picture('logo'),
        logoUrl: null,
        initial: 'S',
      }).toString() +
      CommunityPictureField({ field: picture('cover') }).toString()
    expect(withoutBfMarks(html)).toMatch(
      /class="community-logo community-logo-48"[^>]*>S</,
    )
    expect(html).toContain('Resizing is unavailable')
    expect(html.match(/type="file"[^>]*disabled/g)).toHaveLength(2)
    dispose()
  })
})

test('Given saved images, When drawing the controls, Then the logo and both remove forms are available', () => {
  createRoot((dispose) => {
    const html =
      CommunityPictureField({
        field: { ...picture('logo'), reset: 'Remove logo' },
        logoUrl: '/logo.png',
        initial: 'S',
      }).toString() +
      CommunityPictureField({
        field: { ...picture('cover'), reset: 'Remove cover' },
      }).toString()
    expect(html).toContain('src="/logo.png"')
    expect(html).toContain('form="community-logo-remove-form"')
    expect(html).toContain('form="community-cover-remove-form"')
    dispose()
  })
})
