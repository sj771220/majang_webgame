-- D1 스키마 (docs/server-spec.md 9장)

CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  login_id      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pw_hash       TEXT NOT NULL,
  nickname      TEXT NOT NULL,
  avatar_key    TEXT,
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at    INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

-- 로그인 실패 제한: key = 'id:{loginId}' 또는 'ip:{ip}', 5분 창
CREATE TABLE login_failures (
  key          TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count        INTEGER NOT NULL
);

CREATE TABLE rooms (
  id           TEXT PRIMARY KEY,
  invite_token TEXT NOT NULL UNIQUE,
  mode         INTEGER NOT NULL,
  host_user_id TEXT NOT NULL,
  status       TEXT NOT NULL,
  created_at   INTEGER NOT NULL
);

CREATE TABLE games (
  id         TEXT PRIMARY KEY,
  room_id    TEXT NOT NULL,
  mode       INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at   INTEGER NOT NULL
);
CREATE INDEX games_ended_at ON games (ended_at);

CREATE TABLE game_players (
  game_id     TEXT NOT NULL,
  seat        INTEGER NOT NULL,
  user_id     TEXT NOT NULL,
  final_score INTEGER NOT NULL,
  rank        INTEGER NOT NULL,
  PRIMARY KEY (game_id, seat)
);
CREATE INDEX game_players_user ON game_players (user_id);

CREATE TABLE player_stats (
  user_id  TEXT NOT NULL,
  mode     INTEGER NOT NULL,
  games    INTEGER NOT NULL DEFAULT 0,
  firsts   INTEGER NOT NULL DEFAULT 0,
  rounds   INTEGER NOT NULL DEFAULT 0,
  wins     INTEGER NOT NULL DEFAULT 0,
  deal_ins INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, mode)
);

CREATE TABLE yaku_stats (
  user_id TEXT NOT NULL,
  mode    INTEGER NOT NULL,
  yaku_id TEXT NOT NULL,
  count   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, mode, yaku_id)
);
