import { expect, test } from 'vitest'
import { CommunityDeleteForm } from './CommunityDeleteForm'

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
