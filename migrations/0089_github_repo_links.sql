-- Migration number: 0089 	 2026-12-12T07:50:39.961Z
-- GitHub repositories as the links of a community (docs/features/f30-communities.md,
-- F30-AC82 and F30-AC89, docs/dev/f30-communities.md).
-- community_links keeps its CHECKs (one of four kinds, a host on all but Luma),
-- which SQLite cannot change without rebuilding the table, and the migrations
-- only add. A community's repositories get a table of their own. url is the
-- one spelling https://github.com/<owner>/<repo> in lower case, and belongs to
-- one community only (D-34).
CREATE TABLE community_repo_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  community_id INTEGER NOT NULL REFERENCES communities (id),
  url TEXT NOT NULL UNIQUE CONSTRAINT community_repo_link_url CHECK (
    length(url) BETWEEN 1 AND 300
    AND url = lower(url)
    AND url LIKE 'https://github.com/%/%'
  ),
  created_at INTEGER NOT NULL
);
CREATE INDEX community_repo_links_community ON community_repo_links (community_id);

-- The repository a related link names, in the same spelling (githubRepoUrlOf
-- in src/links/github-repo.ts), or NULL. New links get it from addLink. The
-- links kept so far get it here, by the same rule written in SQL, and
-- src/db/repo-url-migration.test.ts checks that both give the same. A link
-- added by the old Worker after this migration keeps NULL.
ALTER TABLE related_links ADD COLUMN repo_url TEXT;

WITH
-- url is URL.href: https, no user or password, a host in lower case.
bare AS (
  SELECT id, substr(url, 9) AS rest
  FROM related_links
  WHERE link_host IN ('github.com', 'www.github.com')
    AND substr(url, 1, 8) = 'https://'
),
-- Without the query and the fragment, whichever comes first.
cut AS (
  SELECT id,
    CASE
      WHEN instr(rest, '?') = 0 AND instr(rest, '#') = 0 THEN rest
      WHEN instr(rest, '?') = 0 THEN substr(rest, 1, instr(rest, '#') - 1)
      WHEN instr(rest, '#') = 0 OR instr(rest, '?') < instr(rest, '#')
        THEN substr(rest, 1, instr(rest, '?') - 1)
      ELSE substr(rest, 1, instr(rest, '#') - 1)
    END AS head
  FROM bare
),
split AS (
  SELECT id,
    substr(head, 1, instr(head, '/') - 1) AS authority,
    substr(head, instr(head, '/') + 1) AS path
  FROM cut
  WHERE instr(head, '/') > 0
),
-- Check the actual host, allowing one final dot but no port or credentials.
trimmed AS (
  SELECT id,
    CASE WHEN substr(path, -1) = '/' THEN substr(path, 1, length(path) - 1)
      ELSE path END AS path
  FROM split
  WHERE authority IN ('github.com', 'github.com.', 'www.github.com', 'www.github.com.')
),
-- Exactly two segments, neither empty.
repos AS MATERIALIZED (
  SELECT id, 'https://github.com/' || lower(path) AS repo_url
  FROM trimmed
  WHERE instr(path, '/') > 1
    AND instr(path, '/') < length(path)
    AND instr(substr(path, instr(path, '/') + 1), '/') = 0
)
UPDATE related_links
SET repo_url = (SELECT repo_url FROM repos WHERE repos.id = related_links.id)
WHERE id IN (SELECT id FROM repos);

CREATE INDEX related_links_repo_url ON related_links (repo_url);
