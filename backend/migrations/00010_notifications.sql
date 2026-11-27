-- +goose Up
CREATE TABLE notifications (
    id TEXT PRIMARY KEY NOT NULL CHECK (length(id) > 0),
    kind TEXT NOT NULL CHECK (length(kind) > 0),
    level TEXT NOT NULL CHECK (level IN ('info', 'success', 'warning', 'error')),
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    source_type TEXT NOT NULL,
    source_id TEXT NOT NULL,
    target_path TEXT,
    dedupe_key TEXT NOT NULL UNIQUE,
    created_at DATETIME NOT NULL,
    read_at DATETIME
);
CREATE INDEX idx_notifications_created ON notifications (created_at DESC, id DESC);
CREATE INDEX idx_notifications_unread ON notifications (read_at, created_at DESC, id DESC) WHERE read_at IS NULL;

-- +goose Down
CREATE TEMP TABLE notifications_down_guard (
    occupied INTEGER NOT NULL CONSTRAINT notifications_down_requires_consistent_backup CHECK (occupied = 0)
);
INSERT INTO notifications_down_guard SELECT EXISTS (SELECT 1 FROM notifications);
DROP TABLE notifications_down_guard;
DROP TABLE notifications;
