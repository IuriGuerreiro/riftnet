-- Bot keys now start with `rift_bot_`. Keys issued with the old `d2_bot_`
-- prefix can no longer authenticate, so mark them revoked for the UI.
UPDATE bot_api_keys SET revoked_at = now() WHERE revoked_at IS NULL;
