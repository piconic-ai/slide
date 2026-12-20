import { defineHandler } from '@/zero/server'
import {
  answerFeed,
  responseOf,
  waitOrAbort,
} from '../../../../feeds/mock-shared-routes'

export default defineHandler((c) => answerFeed(c.req.raw))
