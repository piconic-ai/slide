import { isShown } from './notice'
import { readNotice } from './notice-store'
import {
  readyView,
  type MaintenanceFrameView,
} from '../operator/operations-maintenance-frame'

const nowSeconds = () => Math.floor(Date.now() / 1000)

/** What the frame "メンテナンスの予定" shows when the operations page opens. */
export async function readMaintenanceFrame(
  env: Env,
): Promise<MaintenanceFrameView> {
  // Read from D1 itself and not from the memory of the band: the operator
  // must see what is stored.
  const current = await readNotice(env.DB)
  return readyView(current, current !== null && isShown(current, nowSeconds()))
}
