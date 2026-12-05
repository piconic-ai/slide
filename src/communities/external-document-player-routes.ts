import { playerForTalk } from './external-player'
import {
  discoverExternalPlayer,
  resolveSpeakerDeckPlayer,
} from './external-oembed-client'
import { externalHtmlSource, speakerDeckDocument } from './external-viewer'

export async function documentPlayer(
  talk: { url: string; playerUrl: string | null },
  env: Env,
) {
  const stored = playerForTalk(talk.url, talk.playerUrl)
  if (stored) return stored
  const speakerDeck = speakerDeckDocument(talk.url)
  if (speakerDeck) return resolveSpeakerDeckPlayer(speakerDeck)
  const source = externalHtmlSource(
    talk.url,
    env.PUBLIC_ORIGIN,
    env.CONTENT_ORIGIN,
  )
  if (!source || process.env.NODE_ENV !== 'production') return null
  const discovered = await discoverExternalPlayer(
    source,
    env.PUBLIC_ORIGIN,
    env.CONTENT_ORIGIN,
  )
  return discovered.playerUrl ?? discovered.sourceUrl
}
