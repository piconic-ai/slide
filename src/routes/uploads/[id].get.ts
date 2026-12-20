import { z } from 'zod'
import { defineHandler } from '@/zero/server'
import { uploadReceiptPage } from '../../uploads/status-page'

export default defineHandler({ param: z.object({ id: z.string() }) })(
  (c, { param }) => uploadReceiptPage(c, param.id),
)
