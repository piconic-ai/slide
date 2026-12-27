import { defineHandler } from '@/zero/server'
import { profilePage } from '../../site/settings-shared-routes'

export default defineHandler((c) => {
  const done = c.req.query('saved')
  return profilePage(c, 'profile', {
    saved: done === 'profile',
    picture:
      done === 'picture'
        ? { kind: 'changed' }
        : done === 'picture-removed'
          ? { kind: 'removed' }
          : undefined,
  })
})
