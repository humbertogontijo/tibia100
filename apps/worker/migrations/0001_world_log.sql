-- The world log (src/worldLog.ts): one row per fact (an event on, a raid, a mini world change)
-- per server day, as Observer reported it through the proxy.
CREATE TABLE IF NOT EXISTS world_log (
  day TEXT NOT NULL,          -- server day, YYYY-MM-DD (from its server save)
  kind TEXT NOT NULL,         -- 'event' | 'raid' | 'mwc'
  world TEXT NOT NULL,        -- '' for events (they are on every world)
  id TEXT NOT NULL,           -- raid id, mini world change notification id, or the event's title
  data TEXT NOT NULL,         -- Observer's fields for it, as JSON
  first_seen INTEGER NOT NULL, -- ms
  last_seen INTEGER NOT NULL,  -- ms
  PRIMARY KEY (day, kind, world, id)
);
CREATE INDEX IF NOT EXISTS world_log_world_day ON world_log (world, day);
