-- Migration number: 0103 	 2027-01-01T04:00:00.000Z
-- Whether Gravatar had a picture of the person when it was last asked
-- (profiles.gravatar_at): 1 or 0, or NULL while that is not known. Lists ask for no
-- picture that is known not to be there (docs/dev/f28-profile.md). No rows are carried
-- over: each person starts with NULL, and the next time Gravatar is asked says it.
ALTER TABLE profiles ADD COLUMN gravatar_found INTEGER
  CHECK (gravatar_found IN (0, 1));

-- The newest people of the top page have no slide to be there for: whether they have
-- a picture changes the page that is kept for everybody (0094). For an author with a
-- public slide gravatar_at, which is written with it, does (0080).
CREATE TRIGGER home_other_profiles_gravatar
AFTER UPDATE OF gravatar_found ON profiles
WHEN OLD.gravatar_found IS NOT NEW.gravatar_found
  AND NOT EXISTS (SELECT 1 FROM decks
    WHERE owner_user_id = NEW.user_id AND public_deployment_id IS NOT NULL)
BEGIN
  UPDATE public_home_generation
  SET sequence = sequence + 1, token = lower(hex(randomblob(16)))
  WHERE id = 1;
END;
