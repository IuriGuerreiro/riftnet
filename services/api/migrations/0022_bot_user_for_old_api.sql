-- After a rollback, the older api inserts into bots without making the bot's
-- user first, and bots_user_fk (0021) refuses that. Make the user here instead.
CREATE FUNCTION create_bot_user() RETURNS trigger AS $$
BEGIN
    INSERT INTO users (id, display_name, is_bot)
    VALUES (NEW.id, left(btrim(NEW.name), 32), true)
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER bots_create_user BEFORE INSERT ON bots
    FOR EACH ROW EXECUTE FUNCTION create_bot_user();
