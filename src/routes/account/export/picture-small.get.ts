import { defineHandler } from '@/zero/server'
import { readSmallPictureObject } from '../../../profile/picture-store'
import { pictureDownload } from '../../../exports/export-shared-routes'

export default defineHandler((c) =>
  pictureDownload(c, readSmallPictureObject, '-96'),
)
