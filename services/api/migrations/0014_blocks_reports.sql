-- Blocks and reports. See docs/features/safety.md.
--
-- A block is one-way: (blocker, blocked). Checks look both ways, so either
-- side blocking stops DMs and friend requests between the pair.

CREATE TABLE user_blocks (
    blocker_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),

    PRIMARY KEY (blocker_id, blocked_id),
    CHECK (blocker_id <> blocked_id)
);

-- The primary key serves "who did I block"; this serves "who blocked me".
CREATE INDEX user_blocks_blocked_idx ON user_blocks (blocked_id);

-- Reports are only stored for now. Review them with SQL, newest open first:
--   SELECT * FROM user_reports WHERE status = 'open' ORDER BY created_at DESC;
CREATE TABLE user_reports (
    id               BIGINT PRIMARY KEY,
    reporter_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    conversation_id  BIGINT,                     -- set when a message is reported
    message_id       BIGINT,
    reason           TEXT NOT NULL,
    note             TEXT NOT NULL DEFAULT '',
    status           TEXT NOT NULL DEFAULT 'open',
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),

    CHECK (reporter_id <> target_id),
    CHECK (reason IN ('spam', 'harassment', 'other')),
    CHECK (status IN ('open', 'reviewed', 'dismissed')),
    CHECK ((conversation_id IS NULL) = (message_id IS NULL))
);

CREATE INDEX user_reports_open_idx ON user_reports (created_at DESC) WHERE status = 'open';
CREATE INDEX user_reports_target_idx ON user_reports (target_id);
