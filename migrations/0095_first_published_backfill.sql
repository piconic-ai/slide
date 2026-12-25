-- A slide published by a Worker older than decks.first_published_at (0028) has
-- no such time. The top page sorts the new slides by it (0096), so that of the
-- version that is public, or was until the slide was paused, stands in.
UPDATE decks SET first_published_at = (
  SELECT deployments.ready_at FROM deployments
  WHERE deployments.id = coalesce(decks.public_deployment_id, decks.resume_deployment_id)
) WHERE first_published_at IS NULL
  AND (public_deployment_id IS NOT NULL OR resume_deployment_id IS NOT NULL);
