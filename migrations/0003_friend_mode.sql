-- Private text the Worker reads at runtime but that never goes in the public repo
-- (e.g. key 'friend_facts': facts about Amir that Pixel Amir may share in friend mode).
CREATE TABLE IF NOT EXISTS private_notes (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated TEXT NOT NULL
);
-- Whether the message was in friend mode (the visitor used Amir's close-friend nickname).
ALTER TABLE messages ADD COLUMN friend INTEGER;
