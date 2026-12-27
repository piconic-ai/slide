import { MAX_SEARCH_CHARS } from '../sticky-notes/list'
import { z } from 'zod'
import { MAX_ARTICLE_CHARS } from '../articles/markdown'
import { LINK_KINDS, MAX_TITLE_LENGTH, MAX_URL_LENGTH } from '../links/link'
import { STICKY_COLORS } from '../sticky-notes/note-rules'
import { MAX_CURSOR_LENGTH } from './files-page'
import type { Scope } from './scope'

const slide = z
  .string()
  .max(100)
  .describe('The URL name returned in slides[].slide.')
const communityId = z.number().int().positive()
const listing = z.literal('external_talk_listing')
const listingId = z
  .number()
  .int()
  .positive()
  .describe('The listingId returned by get for this gathering.')
const gatheringPage = {
  object: listing,
  gatheringUrl: z
    .string()
    .describe('Full public /link/ page URL on this service.'),
  communityId: communityId
    .optional()
    .describe('Use the selected ID if asked to choose a community.'),
}
const communityMeeting = {
  object: listing,
  communityId,
  meetingUrl: z.string(),
}

const getPayload = z.union([
  z
    .strictObject({
      object: z.literal('sticky_notes'),
      color: z.enum(STICKY_COLORS).optional(),
      words: z
        .string()
        .refine((text) => [...text].length <= MAX_SEARCH_CHARS)
        .meta({ maxLength: MAX_SEARCH_CHARS })
        .optional(),
      cursor: z.string().max(MAX_CURSOR_LENGTH).optional(),
    })
    .describe(
      `Read your own sticky notes newest first. Filter by color (navy is shown as blue) and words (up to ${MAX_SEARCH_CHARS} characters), and continue with nextCursor using the same filters.`,
    ),
  z
    .strictObject({ object: z.literal('slide'), slide: slide.optional() })
    .describe(
      'Omit slide to list your slides; supply it for the upload and publication status.',
    ),
  z
    .strictObject({
      object: z.literal('slide_files'),
      slide,
      cursor: z.string().max(MAX_CURSOR_LENGTH).optional(),
    })
    .describe(
      'Get downloadable files of published and prepared versions. Continue with nextCursor.',
    ),
  z
    .strictObject({ object: z.literal('article'), slide })
    .describe(
      'Get the article draft, revision, published text and related links.',
    ),
  z
    .strictObject({ object: z.literal('account') })
    .describe('Export the signed-in author’s account data.'),
  z.strictObject(gatheringPage),
  z.strictObject(communityMeeting),
])
export const getInput = z.strictObject({ payload: getPayload })
export type GetPayload = z.infer<typeof getPayload>

const textFiles = z
  .array(
    z.strictObject({
      path: z
        .string()
        .describe('Relative path such as index.html or assets/app.css.'),
      text: z.string().describe('UTF-8 file contents.'),
    }),
  )
  .min(1)
  .describe(
    'Built text files, including index.html at the top level, up to 1 MB total.',
  )
const inventory = z
  .array(
    z.strictObject({
      path: z
        .string()
        .describe('Relative path such as index.html or img/cover.png.'),
      size: z.number().int().nonnegative().describe('Size in bytes.'),
      sha256: z.string().describe('SHA-256 of these bytes as lowercase hex.'),
    }),
  )
  .min(1)
  .max(500)
  .describe(
    'Every built file, including index.html at the top level. PUT the bytes using the returned URLs and credential.',
  )
const newSlide = {
  create: z.literal(true),
  title: z.string().max(200).optional(),
}
const externalFields = {
  slideUrl: z.string().describe('The URL of the slide itself.'),
  title: z.string().describe('Title verified on the original slide page.'),
  presenter: z.string().optional(),
  announcementUrl: z
    .string()
    .optional()
    .describe('The presenter’s own announcement for this talk.'),
  playerUrl: z
    .string()
    .optional()
    .describe('Verified Speaker Deck or Docswell player URL.'),
}
const listingChanges = {
  title: externalFields.title.optional(),
  announcementUrl: z
    .string()
    .nullable()
    .optional()
    .describe('Omit to keep the announcement; pass null to clear it.'),
}
const listedTalk = { ...gatheringPage, listingId }

const savePayload = z.union([
  z.strictObject({
    object: z.literal('slide'),
    create: z.literal(true),
    url: z
      .string()
      .describe('Original HTTP or HTTPS URL of an externally hosted slide.'),
  }),
  z.strictObject({
    object: z.literal('slide_publication'),
    slide,
    action: z.enum(['publish', 'unpublish']),
  }),
  z.strictObject({ object: z.literal('slide'), ...newSlide, files: textFiles }),
  z.strictObject({ object: z.literal('slide'), slide, files: textFiles }),
  z.strictObject({
    object: z.literal('slide_upload'),
    ...newSlide,
    files: inventory,
  }),
  z.strictObject({
    object: z.literal('slide_upload'),
    slide,
    files: inventory,
  }),
  z
    .strictObject({
      object: z.literal('slide_upload'),
      uploadId: z.string().max(100),
      credential: z.string().regex(/^[A-Za-z0-9._~-]{20,200}$/),
    })
    .describe(
      'Finish an upload after sending every file. Use its uploadId and credential.',
    ),
  z.strictObject({
    object: z.literal('article'),
    slide,
    body: z
      .string()
      .max(MAX_ARTICLE_CHARS * 2 + 1000)
      .describe('Whole article draft as Markdown.'),
    revision: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe('Revision returned by get. Required for an existing article.'),
  }),
  z.strictObject({
    object: z.literal('related_link'),
    slide,
    kind: z.enum(LINK_KINDS).optional(),
    url: z.string().max(MAX_URL_LENGTH + 100),
    title: z
      .string()
      .max(MAX_TITLE_LENGTH * 4)
      .optional(),
  }),
  z.strictObject({ ...gatheringPage, ...externalFields }),
  z.strictObject({ ...communityMeeting, ...externalFields }),
  z.strictObject({
    ...listedTalk,
    changes: z
      .strictObject(listingChanges)
      .refine(
        (changes) =>
          changes.title !== undefined || changes.announcementUrl !== undefined,
        'Specify title or announcementUrl.',
      )
      .meta({ minProperties: 1 }),
  }),
  z.strictObject({
    ...listedTalk,
    expectedSlideUrl: z
      .string()
      .describe('The slideUrl from the listing you read.'),
    changes: z.strictObject({
      ...listingChanges,
      slideUrl: externalFields.slideUrl,
      playerUrl: z
        .string()
        .optional()
        .describe('Verified Speaker Deck player URL for the corrected slide.'),
    }),
  }),
])
export const saveInput = z.strictObject({ payload: savePayload })
export type SavePayload = z.infer<typeof savePayload>

const removePayload = z.union([
  z.strictObject({
    object: z.literal('related_link'),
    slide,
    linkId: z.string().max(100),
  }),
  z.strictObject(listedTalk),
  z.strictObject({ object: listing, listingId, communityId }),
])
export const removeInput = z.strictObject({ payload: removePayload })
export type RemovePayload = z.infer<typeof removePayload>

// The SDK asks for a scope challenge before it validates the whole payload.
const target = z.object({
  payload: z.object({ object: z.string(), slide: z.unknown().optional() }),
})
type Scopes = readonly [Scope, ...Scope[]]
const upload = ['slides:upload'] as const
const read = ['slides:export', 'slides:upload'] as const
const community = ['communities:external-talks'] as const
const scopesByObject = {
  get: {
    slide: read,
    article: read,
    account: ['slides:export'],
    sticky_notes: ['slides:export'],
    slide_files: ['slides:export'],
    external_talk_listing: community,
  } satisfies Record<GetPayload['object'], Scopes>,
  save: {
    slide_publication: ['slides:publish'],
    slide: upload,
    slide_upload: upload,
    article: upload,
    related_link: upload,
    external_talk_listing: community,
  } satisfies Record<SavePayload['object'], Scopes>,
  remove: {
    related_link: upload,
    external_talk_listing: community,
  } satisfies Record<RemovePayload['object'], Scopes>,
}

export function acceptedScopes(
  tool: keyof typeof scopesByObject,
  args: unknown,
): Scopes | undefined {
  const parsed = target.safeParse(args)
  if (!parsed.success) return
  const { object, slide } = parsed.data.payload
  if (tool === 'get' && object === 'slide' && slide !== undefined) return upload
  const choices: Readonly<Record<string, Scopes>> = scopesByObject[tool]
  return Object.hasOwn(choices, object) ? choices[object] : undefined
}
