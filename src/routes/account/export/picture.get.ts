import { defineHandler } from '@/zero/server'
import { readPictureObject } from '../../../profile/picture-store'
import {
  pictureDownload,
  ExportContext,
  ownerOf,
  slideNotFound,
} from '../../../exports/export-shared-routes'

export default defineHandler((c) => pictureDownload(c, readPictureObject, ''))
