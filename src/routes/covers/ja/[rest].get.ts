import { answerTranslatedCoverPath } from '../../../covers/translated-image-shot-routes'
import { defineHandler, CoverEnv } from '../../../covers/cover-shared-routes'

export const constraints = { rest: '.+' }

export default defineHandler(answerTranslatedCoverPath)
