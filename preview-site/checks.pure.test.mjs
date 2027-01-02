import { expect, test } from 'vitest'
import { modeOf, previewSiteProblems } from './checks.mjs'

const origins = {
  site: 'https://preview.slide.example',
  content: 'https://*-preview.slides.example',
  team: 'https://team.access.example',
  madeAt: Date.UTC(2027, 0, 1, 12, 0, 9),
}
const SLIDES =
  'https://d-00000000-0000-4000-8000-000000000000-preview.slides.example/'
const guarded = () =>
  new Response(null, {
    status: 302,
    headers: { Location: 'https://team.access.example/cdn-cgi/access/login/x' },
  })
const builtAt =
  (time, status = 404) =>
  () =>
    new Response(null, {
      status,
      headers: {
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Preview-Site': `2027-01-01T${time}.000Z`,
      },
    })
const ours = builtAt('12:00:09')

const problemsWith = (answers) =>
  previewSiteProblems(async (url) => {
    const answer = {
      [`${origins.site}/`]: guarded,
      [SLIDES]: ours,
      ...answers,
    }[url]
    if (!answer) throw new Error(`asked for ${url}`)
    return answer()
  }, origins)

test('PRV-AC3: Given Access stands before the pages and the slides have their own hosts, When the preview site is looked at from outside, Then nothing is wrong', async () => {
  expect(await problemsWith({})).toEqual([])
})

test.each([
  ['opens for anybody', () => new Response('top'), /Access does not stand/],
  ['answers missing by itself', ours, /Access does not stand/],
  [
    'sends people on to another site',
    () => Response.redirect('https://team.access.example.evil.example/', 302),
    /Access does not stand/,
  ],
  [
    'shows the page and names Access beside it',
    () =>
      new Response('top', {
        headers: { Location: 'https://team.access.example/cdn-cgi/x' },
      }),
    /Access does not stand/,
  ],
  ['has no certificate yet', () => Promise.reject(new Error()), /not answer/],
])(
  'PRV-AC3: Given the host of the pages %s, When it is looked at from outside, Then that is told',
  async (_, answer, words) => {
    const problems = await problemsWith({ [`${origins.site}/`]: answer })
    expect(problems).toEqual([expect.stringMatching(words)])
  },
)

test.each([
  [
    'production',
    () =>
      new Response(null, {
        status: 404,
        headers: { 'X-Robots-Tag': 'noindex, nofollow' },
      }),
    /another Worker/,
  ],
  ['the build before', builtAt('11:59:59'), /not this one/],
  ['a build of somebody else', builtAt('12:00:10'), /not this one/],
  ['a build of no time', builtAt('25:00:00'), /not this one/],
  ['a place that is not filled', builtAt('12:00:09', 500), /not in place/],
  ['a page', () => new Response('x'), /another Worker/],
  ['nobody', () => Promise.reject(new Error()), /not answer/],
])(
  'PRV-AC5: Given %s answers on the hosts of the slides, When they are looked at from outside, Then that is told',
  async (_, answer, words) => {
    expect(await problemsWith({ [SLIDES]: answer })).toEqual([
      expect.stringMatching(words),
    ])
  },
)

test.each([
  [[], 'deploy'],
  [['--dry-run'], 'rehearse'],
  [['--dryrun'], null],
  [['--', '--dry-run'], null],
  [['--dry-run', '--force'], null],
])(
  'PRV-AC1: Given the command is run with %j, When it is read, Then it is to %s',
  (args, mode) => {
    expect(modeOf(args)).toBe(mode)
  },
)
