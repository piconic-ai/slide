import { defineHandler } from '@/zero/server'
import { accountDownloadLinks } from '../../exports/links'
import {
  exportPageCount,
  exportPageOf,
  exportSlideRows,
  exportWindow,
} from '../../exports/list-view'
import { countSlides, listSlideSummaries } from '../../exports/slide-rows-store'
import { hasSmallPicture, readPictureTime } from '../../profile/picture-store'
import { settingsExportFrame } from '../../site/settings-export-frame'
import { settingsPage } from '../../site/settings-shared-routes'

export default defineHandler((c) =>
  settingsPage(c, 'export', async (owner, lang) => {
    const [pictureTime, count] = await Promise.all([
      readPictureTime(c.env.DB, owner.userId),
      countSlides(c.env.DB, owner.userId),
    ])
    const page = exportPageOf(c.req.query('page'), count)
    const [slides, small] = await Promise.all([
      listSlideSummaries(c.env.DB, owner.userId, exportWindow(page)),
      pictureTime !== null && hasSmallPicture(c.env.UPLOADS, owner.userId),
    ])
    const picture = small ? 'pictureAndSmall' : 'picture'
    return settingsExportFrame(
      {
        account: accountDownloadLinks(
          { picture: pictureTime === null ? 'none' : picture },
          lang,
        ),
        slides: exportSlideRows(slides, lang),
        page,
        lastPage: exportPageCount(count),
      },
      lang,
    )
  }),
)
