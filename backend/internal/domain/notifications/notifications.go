// notifications.go：定义站内通知的持久化字段、游标分页和实时变化事件。

// Package notifications 定义单管理员通知中心领域类型。
package notifications

import (
	"errors"
	"time"
)

var (
	ErrInvalid  = errors.New("invalid notification request")
	ErrNotFound = errors.New("notification not found")
)

// Level 表示通知严重程度。
type Level string

const (
	Info    Level = "info"
	Success Level = "success"
	Warning Level = "warning"
	Error   Level = "error"
)

// Notification 保存管理员可见的脱敏通知及其来源关联。
type Notification struct {
	ID         string
	Kind       string
	Level      Level
	Title      string
	Message    string
	SourceType string
	SourceID   string
	TargetPath *string
	DedupeKey  string
	CreatedAt  time.Time
	ReadAt     *time.Time
}

// Page 描述通知游标分页参数。
type Page struct {
	Limit  int
	Cursor string
}

// ListResult 返回通知列表和当前未读数。
type ListResult struct {
	Items       []Notification
	NextCursor  *string
	UnreadCount int64
}

// Event 描述通知状态变化，客户端收到后重新查询持久状态。
type Event struct {
	ID         string
	Change     string
	SourceType string
	SourceID   string
}
