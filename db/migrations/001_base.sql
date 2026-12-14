CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text NOT NULL UNIQUE CHECK (email = lower(email)),
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
    password_hash text,
    email_verified timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    last_active_at timestamptz
);

CREATE TABLE accounts (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider text NOT NULL,
    provider_account_id text NOT NULL,
    PRIMARY KEY (provider, provider_account_id)
);

CREATE TABLE conversations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text CHECK (char_length(name) BETWEEN 1 AND 60),
    direct_key text UNIQUE,
    created_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_activity timestamptz NOT NULL DEFAULT now(),
    CHECK ((direct_key IS NULL) = (name IS NOT NULL))
);

CREATE TABLE members (
    conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_read_seq bigint NOT NULL DEFAULT 0,
    theme text NOT NULL DEFAULT 'grove' CHECK (theme IN ('grove', 'dusk', 'rose', 'slate')),
    PRIMARY KEY (conversation_id, user_id)
);

CREATE INDEX members_by_user ON members(user_id, conversation_id);

CREATE TABLE messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    seq bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
    conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    sender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    client_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('text', 'emoji-sticker', 'keyboard-sticker')),
    body text CHECK (char_length(body) BETWEEN 1 AND 2000),
    sticker_png bytea CHECK (octet_length(sticker_png) <= 65536),
    reply_to_id uuid REFERENCES messages(id) ON DELETE SET NULL,
    root_id uuid REFERENCES messages(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    unsent_at timestamptz,
    UNIQUE (sender_id, client_id),
    CHECK (
      (unsent_at IS NOT NULL AND body IS NULL AND sticker_png IS NULL) OR
      (unsent_at IS NULL AND (
        (kind IN ('text', 'emoji-sticker') AND body IS NOT NULL AND sticker_png IS NULL) OR
        (kind = 'keyboard-sticker' AND body IS NULL AND sticker_png IS NOT NULL)
      ))
    )
);

CREATE INDEX messages_chat_timeline ON messages(conversation_id, seq DESC) WHERE root_id IS NULL;
CREATE INDEX messages_chat_latest ON messages(conversation_id, seq DESC);
CREATE INDEX messages_thread_timeline ON messages(root_id, seq DESC) WHERE root_id IS NOT NULL;

CREATE TABLE reactions (
    message_id uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    emoji text NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 32),
    PRIMARY KEY (message_id, user_id, emoji)
);

CREATE TABLE auth_limits (
    key text PRIMARY KEY,
    attempts integer NOT NULL,
    expires_at timestamptz NOT NULL
);

CREATE INDEX auth_limits_expiration ON auth_limits(expires_at);
