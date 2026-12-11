CREATE TABLE documents (collection TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (collection, id));
--> statement-breakpoint
CREATE TABLE metadata (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
--> statement-breakpoint
INSERT INTO metadata (key, value) VALUES ('revision', 0);
--> statement-breakpoint
CREATE TABLE asset_metadata (id TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, available INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE profiles (user_id TEXT PRIMARY KEY, name TEXT NOT NULL);
