import { defineHandler } from '@/zero/server'
import { readSmallPictureObject } from '../../../profile/picture-store'
import {
  pictureDownload,
  ExportContext,
  ownerOf,
  slideNotFound,
} from '../../../exports/export-shared-routes'

export default defineHandler((c) =>
  pictureDownload(c, readSmallPictureObject, '-96'),
)
