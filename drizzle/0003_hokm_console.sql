CREATE TABLE hokm_presence (
  session TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at INTEGER NOT NULL,
  seen_at INTEGER NOT NULL,
  left_at INTEGER
);
--> statement-breakpoint
CREATE INDEX hokm_presence_lookup ON hokm_presence(user_id,left_at,seen_at DESC);
--> statement-breakpoint
CREATE INDEX hokm_presence_recent ON hokm_presence(seen_at DESC);
--> statement-breakpoint
CREATE TABLE hokm_avatar_selection (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  sku TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE hokm_catalog (
  sku TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('table','deck','avatar')),
  name TEXT NOT NULL,
  detail TEXT NOT NULL,
  variant TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price BETWEEN 0 AND 100000),
  active INTEGER NOT NULL CHECK (active IN (0,1)),
  offer_price INTEGER CHECK (offer_price > 0 AND offer_price < price),
  offer_until INTEGER,
  image TEXT,
  updated_at INTEGER NOT NULL,
  CHECK ((offer_price IS NULL) = (offer_until IS NULL))
);
--> statement-breakpoint
CREATE TABLE hokm_networks (
  code TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  hint TEXT NOT NULL DEFAULT '',
  validator TEXT NOT NULL CHECK (validator IN ('tron','text')),
  active INTEGER NOT NULL CHECK (active IN (0,1))
);
--> statement-breakpoint
INSERT INTO hokm_networks(code,label,hint,validator,active) VALUES('TRC20','ترون · TRC20','آدرس ترون با T شروع می‌شود.','tron',1);
--> statement-breakpoint
ALTER TABLE hokx_requests RENAME TO hokx_requests_old;
--> statement-breakpoint
CREATE TABLE hokx_requests (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  submission_key TEXT NOT NULL,
  reference TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('topup','withdrawal','ticket')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','review','closed','completed')),
  manx INTEGER,
  toman INTEGER,
  network TEXT,
  wallet_address TEXT,
  subject TEXT,
  message TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (user_id,submission_key),
  CHECK (
    (kind='topup' AND typeof(manx)='integer' AND manx BETWEEN 500 AND 9007199254740
      AND typeof(toman)='integer' AND toman=1000*manx
      AND (manx IN (500,1000,1500,2000) OR manx>2000)
      AND network IS NULL AND wallet_address IS NULL AND subject IS NULL AND message IS NULL)
    OR
    (kind='withdrawal' AND typeof(manx)='integer' AND manx BETWEEN 1 AND 9007199254740
      AND toman IS NULL AND network IS NOT NULL AND wallet_address IS NOT NULL
      AND length(wallet_address) BETWEEN 8 AND 180 AND subject IS NULL AND message IS NULL)
    OR
    (kind='ticket' AND manx IS NULL AND toman IS NULL AND network IS NULL AND wallet_address IS NULL
      AND subject IS NOT NULL AND length(subject) BETWEEN 3 AND 100
      AND message IS NOT NULL AND length(message) BETWEEN 8 AND 1500)
  )
);
--> statement-breakpoint
INSERT INTO hokx_requests SELECT * FROM hokx_requests_old;
--> statement-breakpoint
DROP TABLE hokx_requests_old;
--> statement-breakpoint
CREATE INDEX hokx_requests_user_kind ON hokx_requests(user_id,kind,id DESC);
--> statement-breakpoint
CREATE INDEX hokx_requests_status ON hokx_requests(status,id DESC);
--> statement-breakpoint
CREATE TABLE hokm_replies (
  id INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES hokx_requests(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX hokm_replies_thread ON hokm_replies(request_id,id);
--> statement-breakpoint
CREATE TABLE hokm_cash_entries (
  request_id INTEGER PRIMARY KEY REFERENCES hokx_requests(id) ON DELETE RESTRICT,
  direction TEXT NOT NULL CHECK (direction IN ('in','out')),
  currency TEXT NOT NULL,
  amount TEXT NOT NULL,
  transaction_id TEXT,
  recorded_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX hokm_cash_history ON hokm_cash_entries(recorded_at DESC);
--> statement-breakpoint
CREATE TABLE hokm_admin_attempts (
  fingerprint TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE hokm_admin_sessions (
  id TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
