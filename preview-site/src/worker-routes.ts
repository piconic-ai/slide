import sample from 'virtual:preview-sample'
import server from '../../src/app/worker-routes'
import { previewSite } from './site-routes'

export {
  AnonymousHome,
  ContentFiles,
  CoverShots,
  FacePictures,
  SmallCovers,
  TranslatedCoverShots,
} from '../../src/app/worker-routes'

/** The Worker `slide-preview` (docs/dev/preview-site.md). Nothing here is in production's. */
export default previewSite(server, sample)
