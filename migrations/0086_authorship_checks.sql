-- Migration number: 0086 	 2026-12-07T11:00:00.000Z
-- A pending dispute is only issued until the claimant asks the operator to
-- check it, which sets requested_at (F47-AC55). checked_at is when the
-- claimant last had the source page read (F47-AC56). Both columns are new
-- and empty, so nothing is dropped and the Worker before this one keeps
-- working with the table.
ALTER TABLE authorship_disputes ADD COLUMN requested_at INTEGER;
ALTER TABLE authorship_disputes ADD COLUMN checked_at INTEGER;
CREATE INDEX authorship_disputes_checked ON authorship_disputes(claimant_user_id, checked_at);
