-- Migration number: 0086 	 2026-12-07T11:00:00.000Z
-- A pending dispute is only issued until the claimant asks the operator to
-- check it, which sets requested_at (F47-AC55). checked_at is when the
-- claimant last had the source page read (F47-AC56). Both columns are new,
-- so nothing is dropped and the Worker before this one keeps working with
-- the table. Disputes already pending were made under the operator-only
-- flow, so they count as asked and stay in the operator's list.
ALTER TABLE authorship_disputes ADD COLUMN requested_at INTEGER;
ALTER TABLE authorship_disputes ADD COLUMN checked_at INTEGER;
UPDATE authorship_disputes SET requested_at = created_at WHERE status = 'pending';
CREATE INDEX authorship_disputes_checked ON authorship_disputes(claimant_user_id, checked_at);
