-- The top page begins with the gatherings and all their slides (F44-AC37), so
-- what gathers slides, and what a community listed from other sites, belongs to
-- the generation of the anonymous home too (docs/dev/home-generation.md). The
-- triggers of 0080 cover the slides, versions and authors here.

-- Links, events, listed slides and the addresses communities hold. A draft's
-- link moves the generation as well: that costs one more reading, while telling
-- drafts apart would have to know every way a slide can be public.
--
-- An edit of a listed slide is not among them. D1 counts what a trigger writes
-- among the changes of the statement, and the Worker that runs while this is
-- applied takes an edit that changed other than one row for a conflict. The
-- edit moves the generation itself (nextHomeGeneration).

CREATE TRIGGER home_related_links_insert
AFTER INSERT ON related_links
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_related_links_update
AFTER UPDATE OF deck_id, title, sanitized_url, gather_key, link_host, repo_url ON related_links
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_related_links_delete
AFTER DELETE ON related_links
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_related_link_events_insert
AFTER INSERT ON related_link_events
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_related_link_events_update
AFTER UPDATE OF event_id, host ON related_link_events
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_related_link_events_delete
AFTER DELETE ON related_link_events
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_external_talks_insert
AFTER INSERT ON external_talks
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_external_talks_update
AFTER UPDATE OF hidden_at ON external_talks
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_external_talks_delete
AFTER DELETE ON external_talks
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_luma_event_aliases_insert
AFTER INSERT ON luma_event_aliases
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_luma_event_aliases_update
AFTER UPDATE OF event_key ON luma_event_aliases
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_luma_event_aliases_delete
AFTER DELETE ON luma_event_aliases
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_community_links_insert
AFTER INSERT ON community_links
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_community_links_update
AFTER UPDATE OF community_id, host ON community_links
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_community_links_delete
AFTER DELETE ON community_links
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_community_repo_links_insert
AFTER INSERT ON community_repo_links
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_community_repo_links_update
AFTER UPDATE OF community_id, url ON community_repo_links
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_community_repo_links_delete
AFTER DELETE ON community_repo_links
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_events_update
AFTER UPDATE OF key, service, ref, host, url, name ON events
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_community_feed_events_insert
AFTER INSERT ON community_feed_events
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_community_feed_events_delete
AFTER DELETE ON community_feed_events
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

-- A slide its author registered on another site, and that author.

CREATE TRIGGER home_external_slides_insert
AFTER INSERT ON external_slides
WHEN NEW.published_at IS NOT NULL AND NEW.released_at IS NULL
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_external_slides_update
AFTER UPDATE OF title, normalized_url, published_at, released_at ON external_slides
WHEN (OLD.published_at IS NOT NULL AND OLD.released_at IS NULL)
  OR (NEW.published_at IS NOT NULL AND NEW.released_at IS NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_external_slides_delete
AFTER DELETE ON external_slides
WHEN OLD.published_at IS NOT NULL AND OLD.released_at IS NULL
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_external_decks_update
AFTER UPDATE OF slug, owner_user_id, hidden_at, deleted_at, paused_at ON decks
WHEN EXISTS (SELECT 1 FROM external_slides
  WHERE deck_id = NEW.id AND published_at IS NOT NULL AND released_at IS NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_external_accounts_update
AFTER UPDATE OF handle ON accounts
WHEN EXISTS (SELECT 1 FROM decks JOIN external_slides ON external_slides.deck_id = decks.id
  WHERE decks.owner_user_id = NEW.user_id
    AND external_slides.published_at IS NOT NULL AND external_slides.released_at IS NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_external_suspensions_insert
AFTER INSERT ON suspensions
WHEN EXISTS (SELECT 1 FROM decks JOIN external_slides ON external_slides.deck_id = decks.id
  WHERE decks.owner_user_id = NEW.user_id
    AND external_slides.published_at IS NOT NULL AND external_slides.released_at IS NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_external_suspensions_delete
AFTER DELETE ON suspensions
WHEN EXISTS (SELECT 1 FROM decks JOIN external_slides ON external_slides.deck_id = decks.id
  WHERE decks.owner_user_id = OLD.user_id
    AND external_slides.published_at IS NOT NULL AND external_slides.released_at IS NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;
