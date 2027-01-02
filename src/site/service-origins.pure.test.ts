import { expect, test } from 'vitest'
import { publicEmbedUrl } from '../communities/external-oembed'
import { serviceOrigins } from './service-origins'

const base = {
  PUBLIC_ORIGIN: 'https://slide.example',
  CONTENT_ORIGIN: 'https://content.example',
}

test('F47-AC60: Given an operator host, When the service origins are listed, Then it is among them with the public and content origins', () => {
  expect(
    serviceOrigins({ ...base, OPERATOR_ORIGIN: 'https://admin.ops.example' }),
  ).toEqual([
    'https://slide.example',
    'https://content.example',
    'https://admin.ops.example',
  ])
})

test('F47-AC60: Given no operator host or a blank one, When the service origins are listed, Then only the configured hosts are listed', () => {
  expect(serviceOrigins(base)).toEqual([
    'https://slide.example',
    'https://content.example',
  ])
  expect(serviceOrigins({ ...base, OPERATOR_ORIGIN: '  ' })).toEqual([
    'https://slide.example',
    'https://content.example',
  ])
})

test('PRV-AC5: Given a Worker that shares the domain of the slides with another, When the slides of either are offered as an external source, Then they are refused', () => {
  const own = serviceOrigins({
    ...base,
    CONTENT_ORIGIN: 'https://*-preview.content.example',
  })
  const id = '0b6f0b55-8c43-4d0e-9a51-3c6a3f0f6a10'
  for (const host of [`d-${id}-preview`, `d-${id}`])
    expect(publicEmbedUrl(`https://${host}.content.example/`, own)).toBeNull()
  expect(publicEmbedUrl('https://talks.example/deck', own)).not.toBeNull()
})

test('F47-AC60: Given a blank public or content origin, When a candidate is checked against the service origins, Then nothing is accepted', () => {
  for (const config of [
    { ...base, CONTENT_ORIGIN: '' },
    { ...base, PUBLIC_ORIGIN: '' },
  ])
    expect(
      publicEmbedUrl('https://talks.example/deck', serviceOrigins(config)),
    ).toBeNull()
})
