CREATE TABLE server_categories (
    server_id bigint NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    id bigint NOT NULL,
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 50),
    position integer NOT NULL DEFAULT 2147483647,
    PRIMARY KEY (server_id, id),
    UNIQUE (server_id, name)
);

ALTER TABLE server_channels
    ADD COLUMN category_id bigint,
    ADD COLUMN position integer NOT NULL DEFAULT 2147483647,
    ADD FOREIGN KEY (server_id, category_id) REFERENCES server_categories (server_id, id)
        ON DELETE SET NULL (category_id);
