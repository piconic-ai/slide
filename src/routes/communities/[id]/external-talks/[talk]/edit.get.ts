import {
  defineHandler,
  ExternalEnv,
  storedEditForm,
  editForm,
  rowBack,
} from '../../../../../communities/external-talk-shared-routes'

export default defineHandler((c) => storedEditForm(c, c.get('talk'), null))
