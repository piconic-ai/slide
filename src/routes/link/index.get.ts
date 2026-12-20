import { defineHandler } from '@/zero/server'
import { gatheringReturnPath } from '../../links/link-address'
import {
  refused,
  C,
  countNotFound,
  switchUrlOf,
  PREFIX,
} from '../../links/link-page-shared-routes'

/**
 * Where the footer's language switch of a page of links lands (F45-AC34).
 * The language middleware has kept `?lang=`; this sends the reader back.
 * `to` is read as a page of links and answered with its one path, which
 * starts `/link/<host>`: nothing else, so no other site, is led to.
 * Registered before `/link/*`, which would also match `/link`.
 */
export default defineHandler((c) => {
  const path = gatheringReturnPath(c.req.query('to'))
  return path ? c.redirect(path, 302) : refused(c)
})
