-- Carry the connection the author saw through the one-time code exchange.
ALTER TABLE mcp_codes ADD COLUMN previous_grant_id TEXT;

-- An author's connection through a client has always been replaced as a unit.
CREATE UNIQUE INDEX mcp_grants_client_owner ON mcp_grants (client_id, owner_user_id);
