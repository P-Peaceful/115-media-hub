// notifications.go：实现通知表的幂等写入、游标查询和已读状态条件更新。

package sqlite

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/mattn/go-sqlite3"
	"gorm.io/gorm"

	domain "github.com/wenzhengcheng/115-media-hub/backend/internal/domain/notifications"
)

type notificationModel struct {
	ID         string `gorm:"primaryKey"`
	Kind       string
	Level      string
	Title      string
	Message    string
	SourceType string
	SourceID   string
	TargetPath *string
	DedupeKey  string `gorm:"uniqueIndex"`
	CreatedAt  time.Time
	ReadAt     *time.Time
}

func (notificationModel) TableName() string { return "notifications" }
func (m notificationModel) domain() domain.Notification {
	return domain.Notification{ID: m.ID, Kind: m.Kind, Level: domain.Level(m.Level), Title: m.Title, Message: m.Message, SourceType: m.SourceType, SourceID: m.SourceID, TargetPath: m.TargetPath, DedupeKey: m.DedupeKey, CreatedAt: m.CreatedAt.UTC(), ReadAt: m.ReadAt}
}
func notificationRow(n domain.Notification) notificationModel {
	return notificationModel{ID: n.ID, Kind: n.Kind, Level: string(n.Level), Title: n.Title, Message: n.Message, SourceType: n.SourceType, SourceID: n.SourceID, TargetPath: n.TargetPath, DedupeKey: n.DedupeKey, CreatedAt: n.CreatedAt.UTC(), ReadAt: n.ReadAt}
}

// Create 持久化通知；唯一去重冲突返回已有记录且不视为失败。
func (d *Database) Create(ctx context.Context, n domain.Notification) (domain.Notification, bool, error) {
	row := notificationRow(n)
	if err := d.orm.WithContext(ctx).Create(&row).Error; err != nil {
		var sqliteErr sqlite3.Error
		if errors.As(err, &sqliteErr) && sqliteErr.Code == sqlite3.ErrConstraint {
			var existing notificationModel
			if findErr := d.orm.WithContext(ctx).Where("dedupe_key = ?", n.DedupeKey).Take(&existing).Error; findErr == nil {
				return existing.domain(), false, nil
			}
		}
		return domain.Notification{}, false, fmt.Errorf("create notification: %w", err)
	}
	return row.domain(), true, nil
}

// List 按 created_at、id 倒序读取通知，并在同一查询边界返回未读数。
func (d *Database) List(ctx context.Context, page domain.Page) (domain.ListResult, error) {
	result := domain.ListResult{Items: []domain.Notification{}}
	err := d.orm.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var rows []notificationModel
		query := tx.Model(&notificationModel{})
		if page.Cursor != "" {
			var cursor notificationModel
			if err := tx.Select("id", "created_at").Where("id = ?", page.Cursor).Take(&cursor).Error; err != nil {
				return domain.ErrInvalid
			}
			query = query.Where("(created_at, id) < (?, ?)", cursor.CreatedAt, cursor.ID)
		}
		if err := query.Order("created_at DESC, id DESC").Limit(page.Limit + 1).Find(&rows).Error; err != nil {
			return fmt.Errorf("list notifications: %w", err)
		}
		if len(rows) > page.Limit {
			rows = rows[:page.Limit]
			result.NextCursor = &rows[len(rows)-1].ID
		}
		for _, row := range rows {
			result.Items = append(result.Items, row.domain())
		}
		return tx.Model(&notificationModel{}).Where("read_at IS NULL").Count(&result.UnreadCount).Error
	})
	return result, err
}

// MarkRead 幂等标记通知已读，并返回更新后的完整通知。
func (d *Database) MarkRead(ctx context.Context, id string, now time.Time) (domain.Notification, error) {
	var row notificationModel
	err := d.orm.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("id = ?", id).Take(&row).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return domain.ErrNotFound
			}
			return err
		}
		if row.ReadAt == nil {
			if err := tx.Model(&notificationModel{}).Where("id = ? AND read_at IS NULL", id).Update("read_at", now.UTC()).Error; err != nil {
				return err
			}
			row.ReadAt = &now
		}
		return nil
	})
	return row.domain(), err
}

// MarkAllRead 将当前所有未读通知一次性标记为已读。
func (d *Database) MarkAllRead(ctx context.Context, now time.Time) ([]domain.Notification, error) {
	var rows []notificationModel
	err := d.orm.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("read_at IS NULL").Find(&rows).Error; err != nil {
			return err
		}
		if len(rows) == 0 {
			return nil
		}
		if err := tx.Model(&notificationModel{}).Where("read_at IS NULL").Update("read_at", now.UTC()).Error; err != nil {
			return fmt.Errorf("mark all notifications read: %w", err)
		}
		return nil
	})
	items := make([]domain.Notification, 0, len(rows))
	for _, row := range rows {
		row.ReadAt = &now
		items = append(items, row.domain())
	}
	return items, err
}
