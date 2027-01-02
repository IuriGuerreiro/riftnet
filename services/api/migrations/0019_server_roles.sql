CREATE TABLE server_roles (
    id BIGINT PRIMARY KEY,
    server_id BIGINT NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 50),
    color INTEGER NOT NULL DEFAULT 0 CHECK (color BETWEEN 0 AND 16777215), -- 0 means no color
    permissions INTEGER NOT NULL DEFAULT 0 CHECK (permissions BETWEEN 0 AND 63),
    position INTEGER NOT NULL, -- higher outranks lower
    UNIQUE (server_id, id),
    UNIQUE (server_id, position) DEFERRABLE INITIALLY IMMEDIATE,
    CHECK (
        (kind = 'everyone' AND position = 0 AND id = server_id)
        OR (kind = 'custom' AND position BETWEEN 1 AND 999)
        OR (kind = 'admin' AND position = 1000 AND permissions = 63)
    )
);

CREATE TABLE server_member_roles (
    server_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    role_id BIGINT NOT NULL,
    PRIMARY KEY (server_id, user_id, role_id),
    CHECK (role_id <> server_id), -- every member already has the everyone role
    FOREIGN KEY (server_id, user_id) REFERENCES server_members(server_id, user_id) ON DELETE CASCADE,
    FOREIGN KEY (server_id, role_id) REFERENCES server_roles(server_id, id) ON DELETE CASCADE
);
CREATE INDEX server_member_roles_role_idx ON server_member_roles (server_id, role_id);

ALTER TABLE server_channels ADD UNIQUE (server_id, id);

-- A row lets the role see the channel. Owners and admins see every channel without one.
CREATE TABLE server_channel_access (
    server_id BIGINT NOT NULL,
    channel_id BIGINT NOT NULL,
    role_id BIGINT NOT NULL,
    can_post BOOLEAN NOT NULL,
    PRIMARY KEY (channel_id, role_id),
    FOREIGN KEY (server_id, channel_id) REFERENCES server_channels(server_id, id) ON DELETE CASCADE,
    FOREIGN KEY (server_id, role_id) REFERENCES server_roles(server_id, id) ON DELETE CASCADE
);
CREATE INDEX server_channel_access_role_idx ON server_channel_access (server_id, role_id);

INSERT INTO server_roles (id, server_id, kind, name, position)
SELECT id, id, 'everyone', 'Everyone', 0 FROM servers;

-- Channel IDs are globally unique, so the first one is a free role ID.
-- A server without channels uses its own ID, negated.
INSERT INTO server_roles (id, server_id, kind, name, permissions, position)
SELECT COALESCE(min(c.id), -s.id), s.id, 'admin', 'Admin', 63, 1000
FROM servers s LEFT JOIN server_channels c ON c.server_id = s.id GROUP BY s.id;

INSERT INTO server_channel_access (server_id, channel_id, role_id, can_post)
SELECT server_id, id, server_id, TRUE FROM server_channels;

CREATE VIEW server_member_grants AS
SELECT server_id, user_id, server_id AS role_id FROM server_members
UNION ALL
SELECT server_id, user_id, role_id FROM server_member_roles;

-- Who can open each channel. One member can appear once per reason they have access.
CREATE VIEW server_channel_grants AS
SELECT c.server_id, c.id AS channel_id, m.user_id, TRUE AS can_post
FROM server_channels c
JOIN server_members m ON m.server_id = c.server_id AND m.role = 'owner'
UNION ALL
SELECT c.server_id, c.id, g.user_id, TRUE
FROM server_channels c
JOIN server_roles r ON r.server_id = c.server_id AND r.kind = 'admin'
JOIN server_member_roles g ON g.server_id = r.server_id AND g.role_id = r.id
UNION ALL
SELECT a.server_id, a.channel_id, g.user_id, a.can_post
FROM server_channel_access a
JOIN server_member_grants g ON g.server_id = a.server_id AND g.role_id = a.role_id;
