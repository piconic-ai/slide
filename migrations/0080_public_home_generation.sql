-- The anonymous home reads one row. The sequence orders writes and the
-- token prevents a restored database from reusing a later cache key.
CREATE TABLE public_home_generation (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  sequence INTEGER NOT NULL CHECK (sequence >= 0),
  token TEXT NOT NULL CHECK (length(token) = 32)
);
INSERT INTO public_home_generation (id, sequence, token)
VALUES (1, 0, lower(hex(randomblob(16))));

CREATE TRIGGER home_decks_insert
AFTER INSERT ON decks
WHEN NEW.public_deployment_id IS NOT NULL
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_decks_update
AFTER UPDATE OF id, slug, owner_user_id, public_deployment_id, hidden_at, deleted_at ON decks
WHEN (OLD.id IS NOT NEW.id
   OR OLD.slug IS NOT NEW.slug
   OR OLD.owner_user_id IS NOT NEW.owner_user_id
   OR OLD.public_deployment_id IS NOT NEW.public_deployment_id
   OR OLD.hidden_at IS NOT NEW.hidden_at
   OR OLD.deleted_at IS NOT NEW.deleted_at)
 AND ((OLD.public_deployment_id IS NOT NULL)
   OR (NEW.public_deployment_id IS NOT NULL))
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_decks_delete
AFTER DELETE ON decks
WHEN OLD.public_deployment_id IS NOT NULL
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_deployments_insert
AFTER INSERT ON deployments
WHEN EXISTS (SELECT 1 FROM decks WHERE id = NEW.deck_id AND public_deployment_id = NEW.id)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_deployments_update
AFTER UPDATE OF id, deck_id, state, title, ready_at, cover_path ON deployments
WHEN (OLD.id IS NOT NEW.id
   OR OLD.deck_id IS NOT NEW.deck_id
   OR OLD.state IS NOT NEW.state
   OR OLD.title IS NOT NEW.title
   OR OLD.ready_at IS NOT NEW.ready_at
   OR OLD.cover_path IS NOT NEW.cover_path)
 AND ((EXISTS (SELECT 1 FROM decks WHERE id = OLD.deck_id AND public_deployment_id = OLD.id))
   OR (EXISTS (SELECT 1 FROM decks WHERE id = NEW.deck_id AND public_deployment_id = NEW.id)))
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_deployments_delete
AFTER DELETE ON deployments
WHEN EXISTS (SELECT 1 FROM decks WHERE id = OLD.deck_id AND public_deployment_id = OLD.id)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_accounts_insert
AFTER INSERT ON accounts
WHEN EXISTS (SELECT 1 FROM decks WHERE owner_user_id = NEW.user_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_accounts_update
AFTER UPDATE OF user_id, handle ON accounts
WHEN (OLD.user_id IS NOT NEW.user_id
   OR OLD.handle IS NOT NEW.handle)
 AND ((EXISTS (SELECT 1 FROM decks WHERE owner_user_id = OLD.user_id AND public_deployment_id IS NOT NULL))
   OR (EXISTS (SELECT 1 FROM decks WHERE owner_user_id = NEW.user_id AND public_deployment_id IS NOT NULL)))
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_accounts_delete
AFTER DELETE ON accounts
WHEN EXISTS (SELECT 1 FROM decks WHERE owner_user_id = OLD.user_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_suspensions_insert
AFTER INSERT ON suspensions
WHEN EXISTS (SELECT 1 FROM decks WHERE owner_user_id = NEW.user_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_suspensions_update
AFTER UPDATE OF user_id ON suspensions
WHEN (OLD.user_id IS NOT NEW.user_id)
 AND ((EXISTS (SELECT 1 FROM decks WHERE owner_user_id = OLD.user_id AND public_deployment_id IS NOT NULL))
   OR (EXISTS (SELECT 1 FROM decks WHERE owner_user_id = NEW.user_id AND public_deployment_id IS NOT NULL)))
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_suspensions_delete
AFTER DELETE ON suspensions
WHEN EXISTS (SELECT 1 FROM decks WHERE owner_user_id = OLD.user_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_profiles_insert
AFTER INSERT ON profiles
WHEN EXISTS (SELECT 1 FROM decks WHERE owner_user_id = NEW.user_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_profiles_update
AFTER UPDATE OF user_id, name, use_gravatar, gravatar_at ON profiles
WHEN (OLD.user_id IS NOT NEW.user_id
   OR OLD.name IS NOT NEW.name
   OR OLD.use_gravatar IS NOT NEW.use_gravatar
   OR OLD.gravatar_at IS NOT NEW.gravatar_at)
 AND ((EXISTS (SELECT 1 FROM decks WHERE owner_user_id = OLD.user_id AND public_deployment_id IS NOT NULL))
   OR (EXISTS (SELECT 1 FROM decks WHERE owner_user_id = NEW.user_id AND public_deployment_id IS NOT NULL)))
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_profiles_delete
AFTER DELETE ON profiles
WHEN EXISTS (SELECT 1 FROM decks WHERE owner_user_id = OLD.user_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_profile_pictures_insert
AFTER INSERT ON profile_pictures
WHEN EXISTS (SELECT 1 FROM decks WHERE owner_user_id = NEW.user_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_profile_pictures_update
AFTER UPDATE OF user_id, uploaded_at ON profile_pictures
WHEN (OLD.user_id IS NOT NEW.user_id
   OR OLD.uploaded_at IS NOT NEW.uploaded_at)
 AND ((EXISTS (SELECT 1 FROM decks WHERE owner_user_id = OLD.user_id AND public_deployment_id IS NOT NULL))
   OR (EXISTS (SELECT 1 FROM decks WHERE owner_user_id = NEW.user_id AND public_deployment_id IS NOT NULL)))
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_profile_pictures_delete
AFTER DELETE ON profile_pictures
WHEN EXISTS (SELECT 1 FROM decks WHERE owner_user_id = OLD.user_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_articles_insert
AFTER INSERT ON articles
WHEN NEW.status = 'published' AND EXISTS (SELECT 1 FROM decks WHERE id = NEW.deck_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_articles_update
AFTER UPDATE OF deck_id, status ON articles
WHEN (OLD.deck_id IS NOT NEW.deck_id
   OR OLD.status IS NOT NEW.status)
 AND ((OLD.status = 'published' AND EXISTS (SELECT 1 FROM decks WHERE id = OLD.deck_id AND public_deployment_id IS NOT NULL))
   OR (NEW.status = 'published' AND EXISTS (SELECT 1 FROM decks WHERE id = NEW.deck_id AND public_deployment_id IS NOT NULL)))
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_articles_delete
AFTER DELETE ON articles
WHEN OLD.status = 'published' AND EXISTS (SELECT 1 FROM decks WHERE id = OLD.deck_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_citations_insert
AFTER INSERT ON citations
WHEN EXISTS (
  SELECT 1 FROM deployments v JOIN decks d ON d.id = v.deck_id
  WHERE v.id = NEW.deployment_id AND d.public_deployment_id = v.id
)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_citations_update
AFTER UPDATE OF deployment_id, target_handle, target_slug ON citations
WHEN (OLD.deployment_id IS NOT NEW.deployment_id
   OR OLD.target_handle IS NOT NEW.target_handle
   OR OLD.target_slug IS NOT NEW.target_slug)
 AND ((EXISTS (
  SELECT 1 FROM deployments v JOIN decks d ON d.id = v.deck_id
  WHERE v.id = OLD.deployment_id AND d.public_deployment_id = v.id
))
   OR (EXISTS (
  SELECT 1 FROM deployments v JOIN decks d ON d.id = v.deck_id
  WHERE v.id = NEW.deployment_id AND d.public_deployment_id = v.id
)))
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_citations_delete
AFTER DELETE ON citations
WHEN EXISTS (
  SELECT 1 FROM deployments v JOIN decks d ON d.id = v.deck_id
  WHERE v.id = OLD.deployment_id AND d.public_deployment_id = v.id
)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_article_citations_insert
AFTER INSERT ON article_citations
WHEN EXISTS (
  SELECT 1 FROM decks d JOIN articles a ON a.deck_id = d.id
  WHERE d.id = NEW.deck_id AND d.public_deployment_id IS NOT NULL AND a.status = 'published'
)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_article_citations_update
AFTER UPDATE OF deck_id, target_handle, target_slug ON article_citations
WHEN (OLD.deck_id IS NOT NEW.deck_id
   OR OLD.target_handle IS NOT NEW.target_handle
   OR OLD.target_slug IS NOT NEW.target_slug)
 AND ((EXISTS (
  SELECT 1 FROM decks d JOIN articles a ON a.deck_id = d.id
  WHERE d.id = OLD.deck_id AND d.public_deployment_id IS NOT NULL AND a.status = 'published'
))
   OR (EXISTS (
  SELECT 1 FROM decks d JOIN articles a ON a.deck_id = d.id
  WHERE d.id = NEW.deck_id AND d.public_deployment_id IS NOT NULL AND a.status = 'published'
)))
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;

CREATE TRIGGER home_article_citations_delete
AFTER DELETE ON article_citations
WHEN EXISTS (
  SELECT 1 FROM decks d JOIN articles a ON a.deck_id = d.id
  WHERE d.id = OLD.deck_id AND d.public_deployment_id IS NOT NULL AND a.status = 'published'
)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;
