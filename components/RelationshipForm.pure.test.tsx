import { expect, it } from 'vitest'
import { handleSchema } from '../src/share/handle'
import { RelationshipForm } from './RelationshipForm'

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
  expect(html).toBe(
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
  expect(html).toBe(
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
  expect(html).toBe(
    '<div class="narrow"><h1></h1><p></p><form method="post" action=""><input type="hidden" name="slide" value=""/><button class="button-primary" type="submit"></button></form><p><a class="button-secondary" href=""></a></p></div>',
  )
})
