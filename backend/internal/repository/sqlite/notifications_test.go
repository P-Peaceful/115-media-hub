// notifications_test.go：使用真实 SQLite 验证通知去重、游标分页和已读状态持久化。

package sqlite

import (
	"testing"
	"time"

	domain "github.com/wenzhengcheng/115-media-hub/backend/internal/domain/notifications"
)

// TestNotificationsPersistence 验证重复来源只保留一条记录，分页和读状态可跨查询恢复。
func TestNotificationsPersistence(t *testing.T) {
	db := taskDatabase(t)
	ctx := t.Context()
	createdAt := time.Date(2026, 11, 28, 0, 0, 0, 0, time.UTC)
	first := domain.Notification{
		ID: "notification-1", Kind: "task.completed", Level: domain.Success,
		Title: "任务已完成", Message: "任务执行成功", SourceType: "task", SourceID: "job-1",
		TargetPath: func() *string { value := "/tasks/job-1"; return &value }(),
		DedupeKey:  "task:job-1:success", CreatedAt: createdAt,
	}
	saved, inserted, err := db.Create(ctx, first)
	if err != nil || !inserted || saved.ID != first.ID {
		t.Fatalf("create notification: %+v %t %v", saved, inserted, err)
	}
	duplicate := first
	duplicate.ID = "notification-duplicate"
	saved, inserted, err = db.Create(ctx, duplicate)
	if err != nil || inserted || saved.ID != first.ID {
		t.Fatalf("dedupe notification: %+v %t %v", saved, inserted, err)
	}
	second := first
	second.ID, second.SourceID, second.DedupeKey = "notification-2", "job-2", "task:job-2:success"
	second.CreatedAt = createdAt.Add(time.Second)
	if _, inserted, err := db.Create(ctx, second); err != nil || !inserted {
		t.Fatalf("create second notification: %t %v", inserted, err)
	}
	page, err := db.List(ctx, domain.Page{Limit: 1})
	if err != nil || len(page.Items) != 1 || page.Items[0].ID != second.ID || page.NextCursor == nil || page.UnreadCount != 2 {
		t.Fatalf("first notification page: %+v %v", page, err)
	}
	page, err = db.List(ctx, domain.Page{Limit: 1, Cursor: *page.NextCursor})
	if err != nil || len(page.Items) != 1 || page.Items[0].ID != first.ID || page.NextCursor != nil {
		t.Fatalf("second notification page: %+v %v", page, err)
	}
	readAt := createdAt.Add(2 * time.Second)
	read, err := db.MarkRead(ctx, first.ID, readAt)
	if err != nil || read.ReadAt == nil || !read.ReadAt.Equal(readAt) {
		t.Fatalf("mark notification read: %+v %v", read, err)
	}
	updated, err := db.MarkAllRead(ctx, readAt.Add(time.Second))
	if err != nil || len(updated) != 1 || updated[0].ID != second.ID {
		t.Fatalf("mark all notifications read: %+v %v", updated, err)
	}
	page, err = db.List(ctx, domain.Page{Limit: 10})
	if err != nil || page.UnreadCount != 0 || page.Items[0].ReadAt == nil || page.Items[1].ReadAt == nil {
		t.Fatalf("read state not persisted: %+v %v", page, err)
	}
}
