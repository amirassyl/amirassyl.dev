-- Every message sent to Pixel Amir, with his reply and what Cloudflare knows about the sender.
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,                 -- ISO time the message arrived
  conversation TEXT,                -- random ID per browser tab
  status INTEGER NOT NULL,          -- 200 reply, 423 ignored, 429 too fast, 502 no reply, 503 sleeping
  tone TEXT,                        -- ok / rude / hostile
  strikes INTEGER,                  -- strikes before this message
  message TEXT,                     -- the visitor's message
  reply TEXT,                       -- Pixel Amir's reply
  ip TEXT,
  country TEXT, region TEXT, city TEXT, postal TEXT,
  latitude TEXT, longitude TEXT, timezone TEXT,
  asn INTEGER, network TEXT,        -- network owner, e.g. "Google LLC"
  colo TEXT,                        -- Cloudflare data centre
  user_agent TEXT, accept_language TEXT,
  page TEXT,                        -- page the chat was on
  came_from TEXT,                   -- document.referrer: where they arrived from
  screen TEXT, client_timezone TEXT, client_language TEXT,
  cf TEXT,                          -- the full request.cf object (JSON)
  headers TEXT                      -- request headers except cookies (JSON)
);
CREATE INDEX IF NOT EXISTS messages_ts ON messages (ts);
CREATE INDEX IF NOT EXISTS messages_conversation ON messages (conversation);
CREATE INDEX IF NOT EXISTS messages_ip ON messages (ip);
