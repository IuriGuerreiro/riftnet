-- Opt-out for "a friend started playing" notifications. See docs/features/notifications.md.
ALTER TABLE notification_preferences
    ADD COLUMN friend_activity BOOLEAN NOT NULL DEFAULT TRUE;
