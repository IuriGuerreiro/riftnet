CREATE TABLE channel_activity (
    channel_id bigint NOT NULL REFERENCES server_channels(id) ON DELETE CASCADE,
    message_id bigint NOT NULL,
    author_id bigint NOT NULL,
    mentions bigint[] NOT NULL,
    PRIMARY KEY (channel_id, message_id)
);
CREATE TABLE channel_reads (
    server_id bigint NOT NULL,
    channel_id bigint NOT NULL,
    user_id bigint NOT NULL,
    through_id bigint NOT NULL,
    PRIMARY KEY (user_id, channel_id),
    FOREIGN KEY (server_id, channel_id) REFERENCES server_channels(server_id,id) ON DELETE CASCADE,
    FOREIGN KEY (server_id, user_id) REFERENCES server_members(server_id,user_id) ON DELETE CASCADE
);
