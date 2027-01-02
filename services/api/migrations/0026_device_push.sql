-- Phone push notifications. See docs/features/notifications.md.
ALTER TABLE devices
    ADD COLUMN push_token TEXT,
    ADD COLUMN push_preview TEXT NOT NULL DEFAULT 'full',
    ADD CONSTRAINT devices_push_preview CHECK (push_preview IN ('full', 'sender', 'hidden'));
CREATE UNIQUE INDEX devices_push_token_idx ON devices (push_token) WHERE push_token IS NOT NULL;
