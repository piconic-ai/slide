-- Migration number: 0103 	 2027-01-01T04:00:00.000Z
-- Whether Gravatar had a picture of the person when it was last asked
-- (profiles.gravatar_at): 1 or 0, or NULL while that is not known. Lists ask for no
-- picture that is known not to be there (docs/dev/f28-profile.md). No rows are carried
-- over: each person starts with NULL, and the next time Gravatar is asked says it.
ALTER TABLE profiles ADD COLUMN gravatar_found INTEGER
  CHECK (gravatar_found IN (0, 1));
