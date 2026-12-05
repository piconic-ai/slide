CREATE TABLE authorship_disputes (
  id TEXT PRIMARY KEY NOT NULL,
  deck_id TEXT NOT NULL REFERENCES external_slides(deck_id) ON DELETE CASCADE,
  claimant_user_id TEXT NOT NULL REFERENCES accounts(user_id) ON DELETE CASCADE,
  verification_code TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CONSTRAINT authorship_dispute_status CHECK (status IN ('pending','accepted','rejected')),
  UNIQUE (deck_id, claimant_user_id)
);
