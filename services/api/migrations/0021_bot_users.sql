-- A bot is a user: bots.id is also its users.id, so messages, members and
-- presence work for bots unchanged. The bot's name is the user's display_name.
-- Bot users have no username, email or password, so they can't log in or show
-- up in user search.
ALTER TABLE users ADD COLUMN is_bot BOOLEAN NOT NULL DEFAULT false;

INSERT INTO users (id, display_name, is_bot)
SELECT id, left(btrim(name), 32), true FROM bots;

ALTER TABLE bots
    ADD CONSTRAINT bots_user_fk FOREIGN KEY (id) REFERENCES users(id) ON DELETE CASCADE;

-- bots.name stays so an older api still works after a rollback. New code writes
-- it on create and reads users.display_name.

-- Deleting a bot (or its owner) also deletes the bot's user.
CREATE FUNCTION delete_bot_user() RETURNS trigger AS $$
BEGIN
    DELETE FROM users WHERE id = OLD.id AND is_bot;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER bots_delete_user AFTER DELETE ON bots
    FOR EACH ROW EXECUTE FUNCTION delete_bot_user();
