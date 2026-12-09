CREATE TABLE IF NOT EXISTS hokx_requests (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  submission_key TEXT NOT NULL,
  reference TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('topup','withdrawal','ticket')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','review','closed')),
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
      AND toman IS NULL AND network IS 'TRC20' AND wallet_address IS NOT NULL AND length(wallet_address)=34
      AND subject IS NULL AND message IS NULL)
    OR
    (kind='ticket' AND manx IS NULL AND toman IS NULL AND network IS NULL AND wallet_address IS NULL
      AND subject IS NOT NULL AND length(subject) BETWEEN 3 AND 100
      AND message IS NOT NULL AND length(message) BETWEEN 8 AND 1500)
  )
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hokx_requests_user_kind ON hokx_requests(user_id,kind,id DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hokx_requests_status ON hokx_requests(status,id DESC);
