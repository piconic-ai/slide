/** @jsxImportSource hono/jsx */
import { expect, it } from 'vitest'
import { handleSchema } from '../share/handle'
import { RelationshipForm } from '@/components/RelationshipForm'
import { RelationshipSignIn } from '@/components/RelationshipSignIn'
import { withoutBfMarks } from './test-bf-marks'

it('Given a handle, When rendered, Then the form posts the handle and slide', () => {
  const html = String(
    <RelationshipForm
      heading="Follow"
      effect="See updates"
      action="/follows"
      handle={handleSchema.parse('alice')}
      back="/@alice"
      submit="Follow"
      backLabel="Back"
    />,
  )
  expect(withoutBfMarks(html)).toBe(
    '<div class="narrow"><h1>Follow</h1><p>See updates</p><form method="post" action="/follows"><input type="hidden" name="handle" value="alice"/><input type="hidden" name="slide" value="/@alice"/><button class="button-primary" type="submit">Follow</button></form><p><a class="button-secondary" href="/@alice">Back</a></p></div>',
  )
})

it('Given escaped text and no handle, When rendered, Then the release form escapes its fields', () => {
  const html = String(
    <RelationshipForm
      heading={'Heading &<"'}
      effect={'Effect &<"'}
      action="/follows/alice/release"
      back={'/a?b=&<"'}
      submit={'Submit &<"'}
      backLabel={'Back &<"'}
    />,
  )
  expect(withoutBfMarks(html)).toBe(
    '<div class="narrow"><h1>Heading &amp;&lt;&quot;</h1><p>Effect &amp;&lt;&quot;</p><form method="post" action="/follows/alice/release"><input type="hidden" name="slide" value="/a?b=&amp;&lt;&quot;"/><button class="button-primary" type="submit">Submit &amp;&lt;&quot;</button></form><p><a class="button-secondary" href="/a?b=&amp;&lt;&quot;">Back &amp;&lt;&quot;</a></p></div>',
  )
})

it('Given empty text, When rendered, Then the form keeps empty values', () => {
  const html = String(
    <RelationshipForm
      heading=""
      effect=""
      action=""
      back=""
      submit=""
      backLabel=""
    />,
  )
  expect(withoutBfMarks(html)).toBe(
    '<div class="narrow"><h1></h1><p></p><form method="post" action=""><input type="hidden" name="slide" value=""/><button class="button-primary" type="submit"></button></form><p><a class="button-secondary" href=""></a></p></div>',
  )
})

it('Given a narrow layout and a Unicode return URL, When rendered, Then the login link encodes the return URL', () => {
  const html = String(
    <RelationshipSignIn
      layout="narrow"
      heading="Follow"
      explanation="Please sign in"
      back="/@alice?x=1&y=ü"
      signIn="Sign in"
      backLabel="Back"
    />,
  )
  expect(withoutBfMarks(html)).toBe(
    '<div class="narrow"><h1>Follow</h1><p>Please sign in</p><p><a class="button-primary" href="/login?to=%2F%40alice%3Fx%3D1%26y%3D%C3%BC">Sign in</a></p><p><a class="button-secondary" href="/@alice?x=1&amp;y=ü">Back</a></p></div>',
  )
})

it('Given a block layout and empty text, When rendered, Then both links keep their destinations', () => {
  const html = String(
    <RelationshipSignIn
      layout="block-confirm"
      heading=""
      explanation=""
      back=""
      signIn=""
      backLabel=""
    />,
  )
  expect(withoutBfMarks(html)).toBe(
    '<div class="block-confirm"><h1></h1><p></p><p><a class="button-primary" href="/login?to="></a></p><p><a class="button-secondary" href=""></a></p></div>',
  )
})
