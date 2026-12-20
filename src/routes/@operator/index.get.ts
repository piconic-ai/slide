import { defineHandler } from '../../operator/handler-shared-routes'
import { listInvites } from '../../auth/invites-store'
import { listReportedSlides } from '../../reports/store'
import { listOperatorCommunities } from '../../communities/admin-store'
import { listStoppedFeeds } from '../../feeds/store'
import { listAuthorshipDisputes } from '../../operator/authorship-store'
import {
  OPERATOR_PAGE_POLICY,
  operatorHome,
  parseOperatorResult,
} from '../../operator/pages'
import { listHiddenDecks, listSuspendedAccounts } from '../../operator/store'
import { parsePage } from '../../operator/pagination'

export default defineHandler(async (c) =>
  c.html(
    operatorHome({
      operator: c.get('operator'),
      reported: await listReportedSlides(c.env.DB),
      disputes: await listAuthorshipDisputes(c.env.DB),
      suspended: await listSuspendedAccounts(c.env.DB),
      invites: await listInvites(c.env.DB),
      ...(await listHiddenDecks(c.env.DB, parsePage(c.req.query('page')))),
      result: parseOperatorResult(c.req.query('result')),
      communities: await listOperatorCommunities(c.env.DB),
      stoppedFeeds: await listStoppedFeeds(c.env.DB),
    }),
    200,
    { 'Content-Security-Policy': OPERATOR_PAGE_POLICY },
  ),
)
