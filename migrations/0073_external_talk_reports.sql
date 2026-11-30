-- Migration number: 0073 	 2026-11-30T06:26:40.169Z
CREATE TABLE external_talk_reports (
  talk_id INTEGER NOT NULL REFERENCES external_talks(id) ON DELETE CASCADE,
  reporter_user_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  note TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (talk_id, reporter_user_id),
  CONSTRAINT external_report_reason CHECK (reason IN ('nuisance', 'rights', 'other'))
);
