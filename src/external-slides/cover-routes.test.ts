import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import server from "../app/routes";
import * as discovery from "../communities/external-oembed-client";
import { applyMigrations } from "../db/test-migrations";
import {
  seedDeck,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from "../publication/test-support";

const platform = await getPlatformProxy<Env>({ persist: false });
const env = testEnv(platform.env);
const source = "https://talks.example/keynote";
const url = TEST_ORIGIN + "/@alice/talks.example/keynote";
beforeAll(async () => {
  await applyMigrations(env.DB);
  await signIn(env, "alice");
  await seedDeck(env.DB, "external-cover");
  await env.DB.prepare(
    "INSERT INTO external_slides (deck_id, source_url, normalized_url, title, published_at, frame_refusal) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind("external-cover", source, source, "Keynote", 1, "x-frame-options")
    .run();
});
afterAll(() => platform.dispose());

/** What a read of the page gives when it says nothing but its cover. */
const pageWith = (image: string | null): discovery.ExternalPage => ({
  image,
  title: null,
  description: null,
});

test("F47-AC17: Given a published external slide, When readers open it before and after its OG image expires, Then the initial HTML reflects the source cover and caches a missing image briefly", async () => {
  const image = "https://images.example/keynote.jpg";
  const discover = vi
    .spyOn(discovery, "discoverExternalPage")
    .mockResolvedValue(pageWith(image));
  const load = async () => {
    const response = await server.fetch(new Request(url), env);
    expect(response.status).toBe(200);
    return (await response.text()).split("</head>")[0];
  };
  try {
    const start = Date.now();
    expect(await load()).toContain(
      `<meta property="og:image" content="${image}"`,
    );
    expect(await load()).toContain(image);
    expect(discover).toHaveBeenCalledTimes(1);
    const expiry = () =>
      env.DB.prepare(
        "SELECT cover_expires_at FROM external_slides WHERE deck_id = 'external-cover'",
      ).first<number>("cover_expires_at");
    expect(await expiry()).toBeGreaterThanOrEqual(start + 86400_000);
    await env.DB.prepare(
      "UPDATE external_slides SET cover_expires_at = 0 WHERE deck_id = 'external-cover'",
    ).run();
    discover.mockResolvedValue(pageWith(null));
    expect(await load()).not.toContain("og:image");
    expect(await load()).not.toContain("og:image");
    expect(discover).toHaveBeenCalledTimes(2);
    expect(await expiry()).toBeLessThanOrEqual(Date.now() + 600_000);
    await env.DB.prepare(
      "UPDATE external_slides SET published_at = NULL, cover_expires_at = 0 WHERE deck_id = 'external-cover'",
    ).run();
    expect((await server.fetch(new Request(url), env)).status).toBe(404);
    expect(discover).toHaveBeenCalledTimes(2);
  } finally {
    discover.mockRestore();
  }
});

test("F47-AC17: Given concurrent refreshes of an expired cover, When a slow lookup fails after another refresh succeeds, Then both readers receive the saved image", async () => {
  const image = "https://images.example/winner.png";
  await env.DB.prepare(
    "UPDATE external_slides SET published_at=1, cover_expires_at=0 WHERE deck_id='external-cover'",
  ).run();
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<discovery.ExternalPage | null>();
  const discover = vi
    .spyOn(discovery, "discoverExternalPage")
    .mockImplementationOnce(() => {
      started.resolve();
      return release.promise;
    })
    .mockResolvedValue(pageWith(image));
  const read = async () =>
    (await (await server.fetch(new Request(url), env)).text()).split(
      "</head>",
    )[0];
  try {
    const slow = read();
    await started.promise;
    expect(await read()).toContain(image);
    release.resolve(null);
    expect(await slow).toContain(image);
    expect(await read()).toContain(image);
    expect(discover).toHaveBeenCalledTimes(2);
  } finally {
    release.resolve(null);
    discover.mockRestore();
  }
});

test.each([
  "UPDATE external_slides SET published_at=NULL WHERE deck_id='external-cover'",
  "UPDATE decks SET deleted_at=123 WHERE id='external-cover'",
])(
  "F47-AC17: Given a cover refresh is pending, When visibility changes with %s, Then its image is omitted",
  async (withdraw) => {
    await env.DB.prepare(
      "UPDATE decks SET deleted_at=NULL WHERE id='external-cover'",
    ).run();
    await env.DB.prepare(
      "UPDATE external_slides SET published_at=1, cover_expires_at=0 WHERE deck_id='external-cover'",
    ).run();
    const discover = vi
      .spyOn(discovery, "discoverExternalPage")
      .mockImplementationOnce(async () => {
        await env.DB.prepare(withdraw).run();
        return pageWith("https://images.example/withdrawn.jpg");
      });
    try {
      const body = await (await server.fetch(new Request(url), env)).text();
      expect(body.split("</head>")[0]).not.toContain("og:image");
      expect(discover).toHaveBeenCalledOnce();
      expect((await server.fetch(new Request(url), env)).status).toBe(404);
    } finally {
      discover.mockRestore();
    }
  },
);

test("F47-AC40, F47-AC42: Given a published external slide, When its page is read again with a new title, Then the shared card carries the new title, the description, and the slide’s own URL", async () => {
  await env.DB.prepare(
    "UPDATE external_slides SET published_at = 1, cover_expires_at = 0, released_at = NULL WHERE deck_id = 'external-cover'",
  ).run();
  // Earlier tests withdrew it.
  await env.DB.prepare(
    "UPDATE decks SET deleted_at = NULL WHERE id = 'external-cover'",
  ).run();
  const discover = vi
    .spyOn(discovery, "discoverExternalPage")
    .mockResolvedValue({
      image: null,
      title: "Keynote 2026",
      description: "What the keynote covers",
    });
  try {
    // The reader whose visit read the page already gets what it says now.
    const response = await server.fetch(new Request(url), env);
    expect(response.status).toBe(200);
    const [head, body] = (await response.text()).split("</head>");
    expect(discover).toHaveBeenCalledOnce();
    expect(body).toContain("Keynote 2026");
    expect(body).toContain("What the keynote covers");
    for (const tag of [
      `<link rel="canonical" href="${url}"`,
      '<meta property="og:type" content="article"',
      '<meta property="og:site_name" content="slide.community"',
      '<meta property="og:title" content="Keynote 2026"',
      `<meta property="og:url" content="${url}"`,
      '<meta property="og:description" content="What the keynote covers"',
    ])
      expect(head).toContain(tag);
  } finally {
    discover.mockRestore();
  }
});
