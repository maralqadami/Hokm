CREATE TABLE IF NOT EXISTS hokx_appearance (
    user_id INTEGER PRIMARY KEY REFERENCES users(id),
    avatar INTEGER NOT NULL DEFAULT 0 CHECK(avatar BETWEEN 0 AND 5),
    deck TEXT NOT NULL DEFAULT 'ivory'
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS hokx_skin_orders (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    sku TEXT NOT NULL,
    stars INTEGER NOT NULL CHECK(stars > 0),
    created_at INTEGER NOT NULL,
    invoice TEXT,
    approval TEXT,
    approved_at INTEGER,
    UNIQUE(user_id,sku,stars)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS hokx_skin_receipts (
    charge_id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL REFERENCES hokx_skin_orders(id),
    received_at INTEGER NOT NULL,
    refunded_at INTEGER
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hokx_skin_receipt_order ON hokx_skin_receipts(order_id,refunded_at);
