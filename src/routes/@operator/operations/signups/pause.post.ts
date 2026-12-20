import {
  defineHandler,
  sameOrigin,
  now,
} from '../../../../operator/handler-shared-routes'
import { setSignupPause } from '../../../../auth/signup-pause-store'

export default defineHandler(sameOrigin, async (c) => {
  const result = await setSignupPause(c.env.DB, {
    paused: true,
    by: c.get('operator').email,
    now: now(),
  })
  console.log(JSON.stringify({ event: 'signup_paused', result }))
  return c.redirect('/operations#signups', 303)
})
