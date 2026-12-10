import type { Lang } from '../src/site/i18n'
import { X_POST_ORIGIN } from '../src/share/x-post'

export function XPostFrame(props: { postId: string; lang: Lang }) {
  const title = props.lang === 'ja' ? 'X の投稿' : 'Post on X'
  const src = `${X_POST_ORIGIN}/embed/Tweet.html?id=${props.postId}&lang=${props.lang}&dnt=true`
  return (
    <iframe
      className="x-post"
      data-viewer-post={props.postId}
      title={title}
      data-viewer-post-src={src}
      height="1"
      loading="lazy"
      referrerpolicy="no-referrer"
      sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
    ></iframe>
  )
}
