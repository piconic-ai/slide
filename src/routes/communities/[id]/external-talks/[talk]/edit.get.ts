import {
  defineHandler,
  rowGuard,
  storedEditForm,
} from '../../../../../communities/external-talk-shared-routes'

export default defineHandler(rowGuard, (c) =>
  storedEditForm(c, c.get('talk'), null),
)
