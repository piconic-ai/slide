-- Migration number: 0085 	 2026-12-07T01:26:32.658Z
-- The compared form of a Speaker Deck deck (speakerdeck.com/<user>/<deck>)
-- and a Docswell document (docswell.com/s/<user>/<ID>-<name>) leaves every
-- query part out (F27-AC91, F27-AC92, the site rules in
-- src/links/url-rules.ts). New rows get the forms from normalizedUrlOf and
-- gatherKeyOf. The rows kept so far get them here, by the same rules written
-- in SQL: a stored form whose host is speakerdeck.com or docswell.com (a
-- port aside) and whose path is such a document is cut at its query.
-- src/db/document-query-migration.test.ts checks that both give the same.
-- The columns rebuilt are the compared forms and the gathering keys of
-- related links, the claims of authors' external slides, and the compared
-- forms and the meeting keys of communities' external talks. Only values
-- are rewritten: nothing is dropped, deleted or rebuilt, and the Worker
-- before this one reads and writes the same columns.
-- A rebuilt form that another row already holds breaks a unique index
-- (external_slides_claim, external_talks_gather_url) and stops the whole
-- migration, so that two registrations of one document are never merged
-- or dropped without a person deciding. Production had no such rows on
-- 2026-12-07 (issue #1058).

-- Related links: the compared form and the key they are gathered by.
WITH
-- The stored forms with a query.
forms AS (
  SELECT id AS row_key, 'normalized_url' AS col, normalized_url AS form FROM related_links
  WHERE normalized_url LIKE 'https://%' AND instr(normalized_url, '?') > 0
  UNION ALL
  SELECT id AS row_key, 'gather_key' AS col, gather_key AS form FROM related_links
  WHERE gather_key LIKE 'https://%' AND instr(gather_key, '?') > 0
),
-- The authority (after https://) and where the query starts.
marked AS (
  SELECT row_key, col, form,
    substr(form, 9, instr(substr(form, 9), '/') - 1) AS authority,
    instr(form, '?') AS mark
  FROM forms
  WHERE instr(substr(form, 9), '/') > 0
),
-- The host without its port, and the path.
split AS (
  SELECT row_key, col, form, mark,
    CASE instr(authority, ':') WHEN 0 THEN authority
      ELSE substr(authority, 1, instr(authority, ':') - 1) END AS host,
    substr(form, 9 + length(authority), mark - 9 - length(authority)) AS path
  FROM marked
  WHERE mark > 9 + length(authority)
),
-- The last segment of a Docswell path, and where its first - is.
named AS (
  SELECT row_key, col, form, mark, host, path,
    substr(path, 4 + instr(substr(path, 4), '/')) AS name
  FROM split
),
dashed AS (
  SELECT row_key, col, form, mark, host, path, name,
    instr(name, '-') AS dash
  FROM named
),
documents AS MATERIALIZED (
  SELECT row_key, col, substr(form, 1, mark - 1) AS bare
  FROM dashed
  WHERE (
      host = 'speakerdeck.com'
      AND path GLOB '/?*/?*' AND path NOT GLOB '/*/*/*'
      AND path NOT GLOB '/player/*' AND path NOT GLOB '/c/*'
    ) OR (
      host = 'docswell.com'
      AND path GLOB '/s/?*/?*' AND path NOT GLOB '/s/*/*/*'
      AND dash > 1 AND length(name) > dash
      AND substr(name, 1, dash - 1) NOT GLOB '*[^0-9A-Za-z]*'
    )
)
UPDATE related_links SET
  normalized_url = coalesce((SELECT bare FROM documents WHERE row_key = related_links.id AND col = 'normalized_url'), normalized_url),
  gather_key = coalesce((SELECT bare FROM documents WHERE row_key = related_links.id AND col = 'gather_key'), gather_key)
WHERE id IN (SELECT row_key FROM documents);

-- Authors' external slides: the form a document is claimed by.
WITH
-- The stored forms with a query.
forms AS (
  SELECT deck_id AS row_key, 'normalized_url' AS col, normalized_url AS form FROM external_slides
  WHERE normalized_url LIKE 'https://%' AND instr(normalized_url, '?') > 0
),
-- The authority (after https://) and where the query starts.
marked AS (
  SELECT row_key, col, form,
    substr(form, 9, instr(substr(form, 9), '/') - 1) AS authority,
    instr(form, '?') AS mark
  FROM forms
  WHERE instr(substr(form, 9), '/') > 0
),
-- The host without its port, and the path.
split AS (
  SELECT row_key, col, form, mark,
    CASE instr(authority, ':') WHEN 0 THEN authority
      ELSE substr(authority, 1, instr(authority, ':') - 1) END AS host,
    substr(form, 9 + length(authority), mark - 9 - length(authority)) AS path
  FROM marked
  WHERE mark > 9 + length(authority)
),
-- The last segment of a Docswell path, and where its first - is.
named AS (
  SELECT row_key, col, form, mark, host, path,
    substr(path, 4 + instr(substr(path, 4), '/')) AS name
  FROM split
),
dashed AS (
  SELECT row_key, col, form, mark, host, path, name,
    instr(name, '-') AS dash
  FROM named
),
documents AS MATERIALIZED (
  SELECT row_key, col, substr(form, 1, mark - 1) AS bare
  FROM dashed
  WHERE (
      host = 'speakerdeck.com'
      AND path GLOB '/?*/?*' AND path NOT GLOB '/*/*/*'
      AND path NOT GLOB '/player/*' AND path NOT GLOB '/c/*'
    ) OR (
      host = 'docswell.com'
      AND path GLOB '/s/?*/?*' AND path NOT GLOB '/s/*/*/*'
      AND dash > 1 AND length(name) > dash
      AND substr(name, 1, dash - 1) NOT GLOB '*[^0-9A-Za-z]*'
    )
)
UPDATE external_slides SET
  normalized_url = coalesce((SELECT bare FROM documents WHERE row_key = external_slides.deck_id AND col = 'normalized_url'), normalized_url)
WHERE deck_id IN (SELECT row_key FROM documents);

-- Communities' external talks: the compared form of the document and the
-- key of the meeting, rewritten in one statement for their unique index.
WITH
-- The stored forms with a query.
forms AS (
  SELECT id AS row_key, 'normalized_url' AS col, normalized_url AS form FROM external_talks
  WHERE normalized_url LIKE 'https://%' AND instr(normalized_url, '?') > 0
  UNION ALL
  SELECT id AS row_key, 'gather_key' AS col, gather_key AS form FROM external_talks
  WHERE gather_key LIKE 'https://%' AND instr(gather_key, '?') > 0
),
-- The authority (after https://) and where the query starts.
marked AS (
  SELECT row_key, col, form,
    substr(form, 9, instr(substr(form, 9), '/') - 1) AS authority,
    instr(form, '?') AS mark
  FROM forms
  WHERE instr(substr(form, 9), '/') > 0
),
-- The host without its port, and the path.
split AS (
  SELECT row_key, col, form, mark,
    CASE instr(authority, ':') WHEN 0 THEN authority
      ELSE substr(authority, 1, instr(authority, ':') - 1) END AS host,
    substr(form, 9 + length(authority), mark - 9 - length(authority)) AS path
  FROM marked
  WHERE mark > 9 + length(authority)
),
-- The last segment of a Docswell path, and where its first - is.
named AS (
  SELECT row_key, col, form, mark, host, path,
    substr(path, 4 + instr(substr(path, 4), '/')) AS name
  FROM split
),
dashed AS (
  SELECT row_key, col, form, mark, host, path, name,
    instr(name, '-') AS dash
  FROM named
),
documents AS MATERIALIZED (
  SELECT row_key, col, substr(form, 1, mark - 1) AS bare
  FROM dashed
  WHERE (
      host = 'speakerdeck.com'
      AND path GLOB '/?*/?*' AND path NOT GLOB '/*/*/*'
      AND path NOT GLOB '/player/*' AND path NOT GLOB '/c/*'
    ) OR (
      host = 'docswell.com'
      AND path GLOB '/s/?*/?*' AND path NOT GLOB '/s/*/*/*'
      AND dash > 1 AND length(name) > dash
      AND substr(name, 1, dash - 1) NOT GLOB '*[^0-9A-Za-z]*'
    )
)
UPDATE external_talks SET
  normalized_url = coalesce((SELECT bare FROM documents WHERE row_key = external_talks.id AND col = 'normalized_url'), normalized_url),
  gather_key = coalesce((SELECT bare FROM documents WHERE row_key = external_talks.id AND col = 'gather_key'), gather_key)
WHERE id IN (SELECT row_key FROM documents);
