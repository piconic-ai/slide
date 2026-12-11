import { serviceOrigins } from '../site/service-origins'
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
  const own = serviceOrigins(env)
  const source = externalHtmlSource(talk.url, own)
  if (!source || process.env.NODE_ENV !== 'production') return null
  const discovered = await discoverExternalPlayer(source, own)
  return discovered.playerUrl ?? discovered.sourceUrl
}
