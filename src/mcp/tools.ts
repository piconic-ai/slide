import { routeOf } from '@/zero/shared'
import { SERVICE_NAME } from '../site/service'
import { MAX_ARTICLE_CHARS } from '../articles/markdown'
import { deckSlugSchema } from '../decks/deck-id'
import {
  ownDeckName,
  ownDeckSharePath,
  type OwnDeck,
  type ShareableDeck,
} from '../decks/own-decks'
import { MAX_LINKS, MAX_TITLE_LENGTH } from '../links/link'
import type { Handle } from '../share/handle'
import { ownerViewerPath } from '../share/path'
import { DEFAULT_UPLOAD_LIMITS } from '../uploads/limits'

const megabytes = (bytes: number) => Math.round(bytes / (1024 * 1024))

/**
 * What the server tells an agent about itself before any tool is called:
 * what it can do, what it cannot, and the limits.
 */
const verifyTitle =
  'For external_talk_listing, open the original distribution page before adding or correcting a title. If you cannot verify it, skip that change and tell the author which URL needs confirmation.'

const readStickyNotes =
  'With slides:export, get object "sticky_notes" reads your own sticky notes newest first. With marked true, only those the author marked, on looking back, as still good. Filter by words. Pass nextCursor as cursor with the same filters until null. Notes are read-only.'

export const SERVER_INSTRUCTIONS = [
  `${SERVICE_NAME} hosts HTML slides. Choose get to read, save to create or update, and remove to detach one link or external slide listing. Pass a payload object. Its object field selects the resource.`,
  'With publication permission, save can publish a slide or return it to draft. The tools cannot delete slides, publish articles, rename a slide URL, or change settings.',
  'Send built static files with index.html at the top level, not as a zip.',
  `Limits: ${megabytes(DEFAULT_UPLOAD_LIMITS.deploymentBytes)} MB per version, ${megabytes(DEFAULT_UPLOAD_LIMITS.fileBytes)} MB per file, ${DEFAULT_UPLOAD_LIMITS.files} files per version.`,
  'Read the article with get before writing it, and pass the revision read. For a published article, save edits the working draft, which readers do not see until the author publishes the update.',
  verifyTitle,
  readStickyNotes,
  'To write out everything, get object "account" and save its account as account.json. Use its slides array (or get object "slide"). For each slide get object "slide_files", follow nextCursor until null, download each file and verify sha256. Then get object "article" for body, publishedBody and relatedLinks. A download URL stops working after an hour or when the author grants additional permissions. Request fresh URLs with get. If an operation needs additional permissions, let the author approve them and retry.',
].join(' ')

export const TOOL_DESCRIPTIONS = {
  get: [
    readStickyNotes,
    'Read one kind of resource. For slide, omit slide to list your slides or pass the URL name to read its status and relatedLinks. For article, read the current body and revision before using save, plus publishedBody and relatedLinks.',
    'For external_talk_listing, use the reader’s gatheringUrl, or communityId with meetingUrl. On choose_community ask the author to choose by name (show @handle for matching names). Match the title, presenter and slideUrl, then use the returned listingId.',
    'For account, write the account object to account.json privately and use its slides for the export. For slide_files, each secret download URL lasts one hour. File contents never come back in the answer. GET the URL without Authorization, store the bytes below the slide and version folder (reject absolute paths or “..”), and verify sha256. Pass nextCursor as cursor until null. Request fresh URLs on expiry and report any unavailable version.',
  ].join(' '),
  save: [
    'Create or update one resource. For an external slide, pass create: true and its original url to register a draft. For hosted slides, send up to 1 MB of text files. Set create to true for a new slide or pass slide for a new version of that slide. For images, binary files or larger uploads, use slide_upload with the file inventory, PUT each file using the returned headers, then save slide_upload with uploadId and credential. Starting an upload replaces an idle unfinished upload and can return upload_busy while receiving a file. To publish a slide or return it to draft, save slide_publication with slide and action publish or unpublish.',
    `This tool cannot publish articles. For article, read it first with get, then send the whole Markdown body (up to ${MAX_ARTICLE_CHARS.toLocaleString('en-US')} characters) and its revision. Omit revision only for a new article. On revision_mismatch read again. Edits to a published article go to its working draft. To embed a slide page, put its share URL with the page number alone on a line.`,
    `For related_link, send an https: URL. Optional kind is video, article, event or other; if omitted the service reads it from the address (event pages on connpass, Doorkeeper and Luma). A public slide is listed on the page of links of that event (/link/ followed by the event’s address without https://). A slide holds up to ${MAX_LINKS} links. Optional title allows ${MAX_TITLE_LENGTH} characters. The service never reads the linked page and returns titleSource (given or none).`,
    'For external_talk_listing, adding a slideUrl and title lists it publicly. On alreadyListed: true, keep the existing listing and continue with the next slide. To edit, get its listingId, then pass gatheringUrl, listingId and changes. Only supplied fields change. For changes.slideUrl also pass the exact listed URL as expectedSlideUrl; a new source drops the old player. Use announcementUrl only for the presenter’s own announcement and null only to clear that link.',
    verifyTitle,
  ].join(' '),
  remove:
    'Detach one existing association. For external_talk_listing, use the listingId returned by get and its gatheringUrl (or communityId). This removes the listing from the community and leaves the original slides online. For related_link pass the author’s slide and the linkId from its relatedLinks. To clear only an announcement URL, use save with changes.announcementUrl set to null.',
} as const

/** Why a tool refuses; the agent passes the reason on to the author. */
export type ToolErrorCode =
  | 'not_allowed'
  | 'unknown_slide'
  | 'unknown_upload'
  | 'unknown_account'
  | 'unavailable'
  | 'invalid_cursor'
  | 'stale_cursor'

const ERROR_MESSAGES: Readonly<Record<ToolErrorCode, string>> = {
  not_allowed:
    'This account cannot put slides up: it is not registered as an author of this service, or it is suspended. Nothing was changed.',
  unknown_slide:
    'The author has no slide with that URL name. Call get with object "slide" to see the names.',
  unknown_upload:
    'The author has no upload with that ID. Call save with object "slide_upload" and the file inventory to start one.',
  unknown_account:
    'The author has no account on this service yet (they have not chosen a handle). Nothing was read.',
  unavailable:
    'The service cannot make addresses to fetch files from at the moment (it is not set up for it). Nothing was listed. Tell the author, and ask them to let the service’s operator know.',
  invalid_cursor:
    'The cursor is not one this tool returned. Call get with object "slide_files" again without a cursor to start from the first file.',
  stale_cursor:
    'The slide changed since that cursor was made (a new version was put up, or the version it listed is no longer exported). Call get with object "slide_files" again without a cursor to start from the first file.',
}

type Structured = Readonly<Record<string, unknown>>
/** The result of a tool: text for the model and the same as data. */
export type ToolResult = {
  content: { type: 'text'; text: string }[]
  structuredContent: Record<string, unknown>
  isError?: true
}

/** A tool's answer, as JSON text and as the same structured value. */
export const toolResult = (value: Structured): ToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
  structuredContent: { ...value },
})

/**
 * A refusal, returned as the tool's result rather than as a protocol
 * error, so the agent reads the reason and can tell the author.
 */
export const toolError = (
  code: ToolErrorCode,
  message: string = ERROR_MESSAGES[code],
): ToolResult => refusalResult(code, message)

/** A refusal with a code of its own, such as a limit an upload met. */
export const refusalResult = (code: string, message: string): ToolResult => ({
  ...toolResult({ error: code, message }),
  isError: true,
})

/** Where one slide's pages are, as absolute URLs. */
export type SlideLinks = Readonly<{
  manageUrl: string
  shareUrl: string | null
}>

/**
 * The links of the author's slide. A share URL exists only while readers
 * can open the slide and the author has a handle.
 */
export function slideLinks(
  origin: string,
  handle: string | null,
  deck: ShareableDeck,
): SlideLinks {
  return {
    manageUrl: new URL(
      routeOf('GET /my/slides/:deck', { params: { deck: deck.slug } }),
      origin,
    ).href,
    shareUrl:
      deck.isPublic && handle !== null
        ? new URL(ownDeckSharePath(handle, deck), origin).href
        : null,
  }
}

const isoOf = (seconds: number) => new Date(seconds * 1000).toISOString()

/** One slide as the tools describe it. */
export const slideView = (
  origin: string,
  handle: string | null,
  deck: OwnDeck,
) => ({
  slide: deck.slug,
  title: ownDeckName(deck),
  visibility: deck.isPublic ? ('public' as const) : ('private' as const),
  ...slideLinks(origin, handle, deck),
  updatedAt: isoOf(deck.updatedAt),
})

/** The newest upload of a slide, whatever became of it. */
export type NewestUpload = Readonly<{
  id: string
  state: 'uploading' | 'ready' | 'failed' | 'expired'
  createdAt: number
  readyAt: number | null
}>

/**
 * A slide's status: whether it is public, and its newest upload. A ready
 * upload that is not the version readers see waits for the author: uploads
 * never change what readers see.
 */
export function statusView(
  origin: string,
  handle: string | null,
  deck: OwnDeck,
  newest: NewestUpload | null,
) {
  // While a slide is public, the version its lists show is the public one.
  const publicUploadId = deck.isPublic
    ? (deck.shown?.deploymentId ?? null)
    : null
  return {
    ...slideView(origin, handle, deck),
    newestUpload: newest && {
      uploadId: newest.id,
      state: newest.state,
      startedAt: isoOf(newest.createdAt),
      readyAt: newest.readyAt === null ? null : isoOf(newest.readyAt),
      isPublicVersion: newest.id === publicUploadId,
    },
  }
}

/**
 * What a tool returns once a version is ready (D-63): the manage page, the
 * author-only preview, and what a person does next. The sentence is for the
 * agent to pass on in the author's language.
 */
export const putView = (
  origin: string,
  slug: string,
  uploadId: string,
  /** The author's handle: with it, the preview is the author's viewer. */
  handle: Handle | null,
) => ({
  slide: slug,
  uploadId,
  visibility: 'private' as const,
  manageUrl: new URL(
    routeOf('GET /my/slides/:deck', { params: { deck: slug } }),
    origin,
  ).href,
  // The author's viewer of this version; an author without a handle has
  // none, and is sent to the manage page.
  previewUrl: new URL(
    handle === null
      ? routeOf('GET /my/slides/:deck', { params: { deck: slug } })
      : ownerViewerPath(handle, deckSlugSchema.parse(slug), uploadId),
    origin,
  ).href,
  nextStep:
    'The files are up and visible to the author only. Ask the author to open manageUrl in a browser, check the slides (previewUrl opens this version in the viewer, where only the author sees it), and press Publish there. Nothing is public until they do; a slide that was already public keeps showing its earlier version until they switch it.',
})

/** One file of a started upload, as the upload routes list it. */
type StartedFile = Readonly<{ id: string; path: string; received: boolean }>

/**
 * What save with object "slide_upload" and the file inventory returns: where to send each file that has not arrived,
 * and the credential to send it with. The credential is the upload's own:
 * it opens nothing but this upload, and stops after an hour.
 */
export const uploadPlan = (
  origin: string,
  started: Readonly<{
    deploymentId: string
    credential: string
    credentialExpiresAt: number
    files: readonly StartedFile[]
  }>,
) => ({
  uploadId: started.deploymentId,
  credential: started.credential,
  credentialExpiresAt: isoOf(started.credentialExpiresAt),
  files: started.files
    .filter((file) => !file.received)
    .map((file) => ({
      path: file.path,
      method: 'PUT' as const,
      url: new URL(
        routeOf('PUT /api/uploads/:id/files/:fileId', {
          params: { id: started.deploymentId, fileId: file.id },
        }),
        origin,
      ).href,
    })),
  headers: { Authorization: `Bearer ${started.credential}` },
  next: 'PUT the exact bytes of each file to its url with the Authorization header above (one request per file, one at a time). Then call save with object "slide_upload", this uploadId and credential.',
})
