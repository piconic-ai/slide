/** What resuming a feed left to say, as `?result=`. */
export const FEED_RESULTS = ['feed_resumed', 'feed_not_stopped'] as const
export type FeedResult = (typeof FEED_RESULTS)[number]
