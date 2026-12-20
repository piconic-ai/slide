import { defineHandler } from '@/zero/server'
import { legalResponse } from '../../site/legal-shared-routes'

export const early = true

export default defineHandler(async (c) => legalResponse(c, 'external'))
