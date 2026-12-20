import { defineHandler } from '../../preview/content-shared-routes'

export default defineHandler((c) => c.text('Not found', 404))
