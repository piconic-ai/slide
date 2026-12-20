import { recordFrom } from '../../../metrics/record-routes'
import { defineHandler } from '@/zero/server'
import { readAccountInfo } from '../../../exports/account-export-store'
import { downloadHeaders } from '../../../exports/download-headers'
import { jsonText } from '../../../exports/slide-info'
import {
  ownerOf,
  ExportContext,
  now,
  slideNotFound,
} from '../../../exports/export-shared-routes'

export default defineHandler(async (c) => {
  const owner = await ownerOf(c)
  if (owner instanceof Response) return owner
  const info = await readAccountInfo(c.env.DB, {
    userId: owner.userId,
    origin: c.env.PUBLIC_ORIGIN,
    now: now(),
  })
  if (!info) return slideNotFound(c)
  recordFrom(c, { name: 'export_downloaded', what: 'account' })
  return new Response(jsonText(info), {
    headers: downloadHeaders({
      contentType: 'application/json; charset=utf-8',
      fileName: `${owner.login}.json`,
    }),
  })
})
