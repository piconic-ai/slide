import { html } from "hono/html";
import { publicEmbedUrl } from "../communities/external-oembed";
import { discoverExternalPage } from "../communities/external-oembed-client";
import { readClaimedDocument } from "./viewer-store";
import { saveSlideCover } from "./cover-store";

type Document = Extract<
  Awaited<ReturnType<typeof readClaimedDocument>>,
  { kind: "public" }
>["document"];

/**
 * The og:image tags, refreshing an expired cover and what the page says. The
 * slide comes back as saved after a refresh, so the reader whose visit read
 * the page already gets its new title and description (F47-AC40).
 */
export async function externalCoverHead(
  env: Env,
  doc: Document,
): Promise<{ head: ReturnType<typeof html>; doc: Document }> {
  const { PUBLIC_ORIGIN, CONTENT_ORIGIN } = env;
  const source = publicEmbedUrl(
    doc.source,
    PUBLIC_ORIGIN,
    CONTENT_ORIGIN,
    true,
  );
  if (!source) return { head: html``, doc };
  const now = Date.now();
  let image = doc.coverImage;
  if (doc.coverExpires === null || doc.coverExpires <= now) {
    // One read of the page refreshes the cover and what it says (F47-AC40).
    const page = await discoverExternalPage(
      source.href,
      PUBLIC_ORIGIN,
      CONTENT_ORIGIN,
    );
    image = page?.image ?? null;
    await saveSlideCover(
      env.DB,
      doc.id,
      doc.source,
      image,
      now,
      doc.coverExpires,
      page,
    );
    // A concurrent refresh or withdrawal may have won while the network was pending.
    const saved = await readClaimedDocument(
      env.DB,
      doc.key,
      doc.key,
      doc.handle,
    );
    if (saved.kind !== "public" || saved.document.id !== doc.id)
      return { head: html``, doc };
    image = saved.document.coverImage;
    doc = saved.document;
  }
  const url = image && publicEmbedUrl(image, PUBLIC_ORIGIN, CONTENT_ORIGIN);
  const head = url
    ? html`<meta property="og:image" content="${url.href}" />
        <meta name="twitter:card" content="summary_large_image" />`
    : html``;
  return { head, doc };
}
