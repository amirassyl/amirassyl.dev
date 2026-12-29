-- Notes visitors asked Pixel Amir to pass on (sent to Amir on Telegram), and Amir's replies,
-- which appear in the visitor's chat. See worker/notes.ts.
CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  conversation TEXT NOT NULL,       -- the browser tab it came from
  ip TEXT,                          -- for the daily limits
  text TEXT NOT NULL,
  telegram_message_id INTEGER       -- the bot's message; Amir replies to it. Empty if sending failed
);
CREATE INDEX IF NOT EXISTS notes_ts ON notes (ts);
CREATE INDEX IF NOT EXISTS notes_telegram ON notes (telegram_message_id);
CREATE TABLE IF NOT EXISTS note_replies (
  telegram_message_id INTEGER PRIMARY KEY, -- Amir's message, so a repeated webhook call can't double it
  ts TEXT NOT NULL,
  conversation TEXT NOT NULL,
  text TEXT NOT NULL,
  delivered TEXT                    -- when the visitor's tab picked it up
);
CREATE INDEX IF NOT EXISTS note_replies_waiting ON note_replies (conversation, delivered);
