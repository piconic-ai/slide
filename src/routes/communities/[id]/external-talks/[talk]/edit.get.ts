import {
  defineHandler,
  ExternalEnv,
  rowGuard,
  storedEditForm,
  editForm,
  rowBack,
} from '../../../../../communities/external-talk-shared-routes'

export default defineHandler(rowGuard, (c) =>
  storedEditForm(c, c.get('talk'), null),
)
