import { defineHandler } from '@/zero/server'
import { profilePage } from '../../site/settings-shared-routes'

/** The list of the settings, beside which a wide screen shows the profile. */
export default defineHandler((c) => profilePage(c, null, {}))
