ALTER TABLE messages ADD COLUMN sticker_target_id uuid REFERENCES messages(id) ON DELETE CASCADE;

ALTER TABLE messages ADD CONSTRAINT messages_sticker_target_check CHECK (
  sticker_target_id IS NULL OR (
    kind IN ('emoji-sticker', 'keyboard-sticker') AND reply_to_id IS NULL AND root_id IS NULL AND sticker_target_id <> id
  )
);

CREATE INDEX messages_attached_stickers ON messages(sticker_target_id, seq)
  WHERE sticker_target_id IS NOT NULL AND unsent_at IS NULL;
