// On a background page, screenshots can stall for about nine seconds waiting for a paint.
export async function bringShotToFront(page: {
  bringToFront(): Promise<unknown>
}): Promise<void> {
  try {
    await page.bringToFront()
  } catch {
    // Capturing still works when the browser cannot focus the page.
  }
}
