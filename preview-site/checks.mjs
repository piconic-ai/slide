// What the deploy of the preview site is asked to do, and what must hold of it from
// outside afterwards. Pure apart from the `send` it is given: `fetch`, or a stand-in of a
// test.

/** Null for anything else: a slip of the pen must not put a build up. */
export function modeOf(args) {
  if (args.length === 0) return 'deploy'
  return args.length === 1 && args[0] === '--dry-run' ? 'rehearse' : null
}

/** A version that no slide has. */
const NO_VERSION = 'd-00000000-0000-4000-8000-000000000000'

const isSentOnTo = ({ status, headers }, start) =>
  status >= 300 &&
  status < 400 &&
  (headers.get('Location') ?? '').startsWith(start)

/**
 * @param {(url: string) => Promise<Response>} send follows no redirect
 * @param {{ site: string, content: string, team: string, madeAt: number }} expected the origins
 *   in the settings of the Worker, and the time its sample was made
 * @returns {Promise<string[]>} a sentence for each thing that does not hold
 */
export async function previewSiteProblems(
  send,
  { site, content, team, madeAt },
) {
  const answer = async (url) => {
    try {
      return await send(url)
    } catch {
      return null
    }
  }
  const problems = []
  const page = await answer(`${site}/`)
  if (!page) problems.push(`${site} does not answer yet`)
  else if (!isSentOnTo(page, `${team}/`))
    problems.push(
      `${site} answers ${page.status} itself: Cloudflare Access does not stand before it`,
    )
  // Both Workers answer 404 here; only the preview site says when it was built. Asking for
  // it also has the sample put in place, before anybody opens a page.
  const slides = await answer(`${content.replace('*', NO_VERSION)}/`)
  const made = slides?.headers.get('X-Preview-Site')
  if (!slides) problems.push('the hosts of the slides do not answer yet')
  else if (!made)
    problems.push(
      `another Worker answers on the hosts of the slides (${slides.status})`,
    )
  else if (made !== new Date(madeAt).toISOString())
    problems.push(`the build of ${made} answers, not this one`)
  else if (slides.status !== 404)
    problems.push(`the sample is not in place (${slides.status})`)
  return problems
}
