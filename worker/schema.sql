-- One row per shared playlist.
CREATE TABLE IF NOT EXISTS rooms (
  id         TEXT PRIMARY KEY,
  owner_key  TEXT NOT NULL,
  name       TEXT,
  version    INTEGER NOT NULL DEFAULT 0,  -- bumped on every write, so clients can poll cheaply
  created    INTEGER NOT NULL
);

-- One row per clip. A row per clip rather than a JSON blob is the whole point:
-- two people adding at the same moment cannot overwrite each other.
CREATE TABLE IF NOT EXISTS clips (
  cid      INTEGER PRIMARY KEY AUTOINCREMENT,
  room     TEXT NOT NULL,
  video    TEXT NOT NULL,
  start_s  REAL NOT NULL DEFAULT 0,
  end_s    REAL,
  title    TEXT,
  pos      REAL NOT NULL,
  created  INTEGER NOT NULL,
  FOREIGN KEY (room) REFERENCES rooms(id)
);

CREATE INDEX IF NOT EXISTS clips_by_room ON clips (room, pos);
