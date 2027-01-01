// What must hold of the preview site from outside, once it is deployed. Pure apart from
// the `send` it is given: `fetch`, or a stand-in of a test.

/** A version that no slide has. */
const NO_VERSION = 'd-00000000-0000-4000-8000-000000000000'

/**
 * @param {(url: string) => Promise<Response>} send follows no redirect
 * @param {{ site: string, content: string, team: string }} origins the settings of the Worker
 * @returns {Promise<string[]>} a sentence for each thing that does not hold
 */
export async function previewSiteProblems(send, { site, content, team }) {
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
  else if (!(page.headers.get('Location') ?? '').startsWith(`${team}/`))
    problems.push(
      `${site} answers ${page.status} itself: Cloudflare Access does not stand before it`,
    )
  // Both Workers answer 404 here; only the preview site asks not to be listed.
  const slides = await answer(`${content.replace('*', NO_VERSION)}/`)
  if (!slides) problems.push('the hosts of the slides do not answer yet')
  else if (slides.status !== 404 || !slides.headers.get('X-Robots-Tag'))
    problems.push(
      `another Worker answers on the hosts of the slides (${slides.status})`,
    )
  return problems
}
