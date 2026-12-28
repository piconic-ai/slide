import { defineHandler } from '@/zero/server'
import { answerFeed } from '../../../../feeds/mock-shared-routes'

export default defineHandler((c) => answerFeed(c.req.raw))
