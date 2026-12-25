import { defineHandler } from '@/zero/server'
import { UPLOAD_PAGE_POLICY, uploadPage } from '../drops/upload-page'

// The page is the same for everyone; the frame asks who is here by itself.
export default defineHandler(async (c) =>
  c.html(await uploadPage(c), 200, {
    'Content-Security-Policy': UPLOAD_PAGE_POLICY,
    'Referrer-Policy': 'no-referrer',
  }),
)
