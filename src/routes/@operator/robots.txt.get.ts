import { defineHandler } from '../../operator/handler-shared-routes'

export const OPERATOR_ROBOTS_TXT = 'User-agent: *\nDisallow: /\n'

export const early = true

export default defineHandler((c) => c.text(OPERATOR_ROBOTS_TXT))
