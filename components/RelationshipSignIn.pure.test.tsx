import { expect, it } from 'vitest'
import { RelationshipSignIn } from './RelationshipSignIn'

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
  expect(html).toBe(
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
  expect(html).toBe(
    '<div class="block-confirm"><h1></h1><p></p><p><a class="button-primary" href="/login?to="></a></p><p><a class="button-secondary" href=""></a></p></div>',
  )
})
