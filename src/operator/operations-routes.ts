import { readAlertsFrame } from '../alerts/alerts-frame-routes'
import { readBackupsFrame } from '../backups/backup-routes'
import { readMaintenanceFrame } from '../maintenance/notice-routes'
import { readSignupsFrame } from './operations-signups-store'

/**
 * The readers of the operations page's frames. The work behind a frame
 * replaces its own reader, and no other line of this table: it reads from D1
 * and the environment, and answers the view its frame draws.
 */
export const operationsReaders = {
  // Work N: the notice schedule.
  maintenance: readMaintenanceFrame,

  // Work R: new sign-ups.
  signups: readSignupsFrame,

  // Work B: the backups.
  backups: readBackupsFrame,

  // Work M: the alerts.
  alerts: readAlertsFrame,
}
