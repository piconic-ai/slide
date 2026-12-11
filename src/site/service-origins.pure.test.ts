import { expect, test } from 'vitest'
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
