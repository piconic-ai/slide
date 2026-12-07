/** Address and message for the same numbered page, including launch frames. */
export function framePageRequest(
  address: string,
  launchOrigin: string | undefined,
  page: number,
  id: number,
) {
  const origin = new URL(launchOrigin ?? address).origin
  return {
    origin,
    message: { type: 'slide:open', page, id },
    fallback: origin + '/#' + page,
  }
}
