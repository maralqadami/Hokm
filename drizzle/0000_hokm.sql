CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    telegram_username TEXT COLLATE NOCASE,
    nickname TEXT,
    alias TEXT UNIQUE COLLATE NOCASE,
    bio TEXT NOT NULL DEFAULT '',
    prompt TEXT,
    theme TEXT NOT NULL DEFAULT 'classic',
    active_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS users_telegram_username ON users(telegram_username);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS queue (
    user_id INTEGER PRIMARY KEY REFERENCES users(id),
    joined_at INTEGER NOT NULL,
    level INTEGER NOT NULL CHECK(level BETWEEN 25 AND 1000 AND level % 25 = 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS queue_level_joined ON queue(level,joined_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mode TEXT NOT NULL CHECK (mode IN ('ranked','private','practice')),
    status TEXT NOT NULL CHECK (status IN ('waiting','active','ended','cancelled')),
    owner_id INTEGER REFERENCES users(id),
    code TEXT UNIQUE,
    state TEXT,
    due_at INTEGER,
    created_at INTEGER NOT NULL,
    ended_at INTEGER
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS games_status_due ON games(status,due_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS seats (
    game_id INTEGER NOT NULL REFERENCES games(id),
    seat INTEGER NOT NULL CHECK (seat BETWEEN 0 AND 3),
    user_id INTEGER REFERENCES users(id),
    PRIMARY KEY (game_id,seat),
    UNIQUE(game_id,user_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS seats_user ON seats(user_id,game_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS invites (
    game_id INTEGER NOT NULL REFERENCES games(id),
    from_id INTEGER NOT NULL REFERENCES users(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL,
    PRIMARY KEY(game_id,user_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS invites_from ON invites(from_id,created_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS results (
    game_id INTEGER NOT NULL REFERENCES games(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    won INTEGER NOT NULL CHECK(won IN (0,1)),
    ranked INTEGER NOT NULL CHECK(ranked IN (0,1)),
    finished_at INTEGER NOT NULL,
    day INTEGER NOT NULL,
    week INTEGER NOT NULL,
    month INTEGER NOT NULL,
    PRIMARY KEY (game_id,user_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS results_user ON results(user_id,finished_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS results_day ON results(ranked,day,user_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS results_week ON results(ranked,week,user_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS results_month ON results(ranked,month,user_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS game_version (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    value INTEGER NOT NULL
);
--> statement-breakpoint
INSERT OR IGNORE INTO game_version VALUES (1, 0);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS game_write_guard (
    id INTEGER PRIMARY KEY,
    matched INTEGER NOT NULL CONSTRAINT game_version_matches CHECK(matched = 1)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL DEFAULT 'feedback',
    message TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS welcome_updates (
    id INTEGER PRIMARY KEY,
    created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS welcome_updates_created ON welcome_updates(created_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS hokm_browser_install (
    bot_id INTEGER NOT NULL,
    origin TEXT NOT NULL,
    username TEXT NOT NULL,
    webhook_secret TEXT NOT NULL,
    connected_at INTEGER,
    PRIMARY KEY (bot_id,origin)
);
