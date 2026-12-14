ALTER TABLE users
    ADD COLUMN google_avatar_url text,
    ADD COLUMN avatar_png bytea CHECK (octet_length(avatar_png) <= 65536),
    ADD COLUMN avatar_revision integer NOT NULL DEFAULT 0;
