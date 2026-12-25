-- The top page begins with the gatherings and all their slides (F44-AC37), and
-- ends with the newest people and communities (F44-AC46). What they are read from
-- belongs to the generation of the anonymous home too, beside the slides,
-- versions and authors of 0080 (docs/dev/home-generation.md).
--
-- An edit of a slide a community listed is not among them. D1 counts what a
-- trigger writes among the changes of the statement, and the Worker that runs
-- while this is applied takes an edit that changed other than one row for a
-- conflict. The edit moves the generation itself (nextHomeGeneration).

-- Links, events, listed slides and the addresses communities hold. A draft's
-- link moves the generation as well: that costs one more reading, while telling
-- drafts apart would have to know every way a slide can be public.

CREATE TRIGGER home_related_links_insert
AFTER INSERT ON related_links
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_related_links_update
AFTER UPDATE OF deck_id, title, sanitized_url, gather_key, link_host, repo_url ON related_links
WHEN OLD.deck_id IS NOT NEW.deck_id
   OR OLD.title IS NOT NEW.title
   OR OLD.sanitized_url IS NOT NEW.sanitized_url
   OR OLD.gather_key IS NOT NEW.gather_key
   OR OLD.link_host IS NOT NEW.link_host
   OR OLD.repo_url IS NOT NEW.repo_url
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
WHEN OLD.event_id IS NOT NEW.event_id
   OR OLD.host IS NOT NEW.host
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

CREATE TRIGGER home_events_update
AFTER UPDATE OF key, service, ref, host, url, name ON events
WHEN OLD.key IS NOT NEW.key
   OR OLD.service IS NOT NEW.service
   OR OLD.ref IS NOT NEW.ref
   OR OLD.host IS NOT NEW.host
   OR OLD.url IS NOT NEW.url
   OR OLD.name IS NOT NEW.name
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
WHEN OLD.hidden_at IS NOT NEW.hidden_at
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
WHEN OLD.event_key IS NOT NEW.event_key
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
WHEN OLD.community_id IS NOT NEW.community_id
   OR OLD.host IS NOT NEW.host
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
WHEN OLD.community_id IS NOT NEW.community_id
   OR OLD.url IS NOT NEW.url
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

-- A slide its author registered on another site. A new look for its cover writes
-- its title again, which moves nothing while the title is the same.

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
WHEN (OLD.title IS NOT NEW.title
   OR OLD.normalized_url IS NOT NEW.normalized_url
   OR OLD.published_at IS NOT NEW.published_at
   OR OLD.released_at IS NOT NEW.released_at)
  AND ((OLD.published_at IS NOT NULL AND OLD.released_at IS NULL)
    OR (NEW.published_at IS NOT NULL AND NEW.released_at IS NULL))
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
WHEN (OLD.slug IS NOT NEW.slug
   OR OLD.owner_user_id IS NOT NEW.owner_user_id
   OR OLD.hidden_at IS NOT NEW.hidden_at
   OR OLD.deleted_at IS NOT NEW.deleted_at
   OR OLD.paused_at IS NOT NEW.paused_at)
  AND EXISTS (SELECT 1 FROM external_slides
    WHERE deck_id = NEW.id AND published_at IS NOT NULL AND released_at IS NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

-- The newest people without public slides, whom 0080 leaves out, and the newest
-- communities. When Gravatar was last asked for a picture is left out: the page
-- shows the same face.

CREATE TRIGGER home_other_accounts_insert
AFTER INSERT ON accounts
WHEN NOT EXISTS (SELECT 1 FROM decks
    WHERE owner_user_id = NEW.user_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_other_accounts_update
AFTER UPDATE OF handle ON accounts
WHEN OLD.handle IS NOT NEW.handle
  AND NOT EXISTS (SELECT 1 FROM decks
    WHERE owner_user_id = NEW.user_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_other_accounts_delete
AFTER DELETE ON accounts
WHEN NOT EXISTS (SELECT 1 FROM decks
    WHERE owner_user_id = OLD.user_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_other_suspensions_insert
AFTER INSERT ON suspensions
WHEN NOT EXISTS (SELECT 1 FROM decks
    WHERE owner_user_id = NEW.user_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_other_suspensions_delete
AFTER DELETE ON suspensions
WHEN NOT EXISTS (SELECT 1 FROM decks
    WHERE owner_user_id = OLD.user_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_other_profiles_insert
AFTER INSERT ON profiles
WHEN NOT EXISTS (SELECT 1 FROM decks
    WHERE owner_user_id = NEW.user_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_other_profiles_update
AFTER UPDATE OF name, use_gravatar ON profiles
WHEN (OLD.name IS NOT NEW.name
   OR OLD.use_gravatar IS NOT NEW.use_gravatar)
  AND NOT EXISTS (SELECT 1 FROM decks
    WHERE owner_user_id = NEW.user_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_other_profiles_delete
AFTER DELETE ON profiles
WHEN NOT EXISTS (SELECT 1 FROM decks
    WHERE owner_user_id = OLD.user_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_other_pictures_insert
AFTER INSERT ON profile_pictures
WHEN NOT EXISTS (SELECT 1 FROM decks
    WHERE owner_user_id = NEW.user_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_other_pictures_update
AFTER UPDATE OF uploaded_at ON profile_pictures
WHEN OLD.uploaded_at IS NOT NEW.uploaded_at
  AND NOT EXISTS (SELECT 1 FROM decks
    WHERE owner_user_id = NEW.user_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_other_pictures_delete
AFTER DELETE ON profile_pictures
WHEN NOT EXISTS (SELECT 1 FROM decks
    WHERE owner_user_id = OLD.user_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_communities_insert
AFTER INSERT ON communities
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_communities_update
AFTER UPDATE OF name ON communities
WHEN OLD.name IS NOT NEW.name
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_communities_delete
AFTER DELETE ON communities
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_community_handles_insert
AFTER INSERT ON handles
WHEN NEW.owner_kind = 'community'
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_community_handles_update
AFTER UPDATE OF handle ON handles
WHEN OLD.handle IS NOT NEW.handle
  AND NEW.owner_kind = 'community'
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_community_handles_delete
AFTER DELETE ON handles
WHEN OLD.owner_kind = 'community'
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;
