ALTER TABLE servers
    ADD COLUMN icon_hash bytea CHECK (octet_length(icon_hash) = 32),
    ADD COLUMN banner_hash bytea CHECK (octet_length(banner_hash) = 32);
