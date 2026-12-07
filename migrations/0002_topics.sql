-- What each message was about and whether Pixel Amir could answer it, tagged in the background.
ALTER TABLE messages ADD COLUMN topic TEXT;      -- projects, experience, education, contact, skills, personal, pixie, small talk, rude, other
ALTER TABLE messages ADD COLUMN answered TEXT;   -- yes / no / n/a (no = he had to say "not sure, ask the real me")
