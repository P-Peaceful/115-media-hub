// service.go：编排通知创建、游标查询、已读变更和有界实时订阅。

// Package notifications 提供站内通知用例服务。
package notifications

import (
	"context"
	"crypto/rand"
	"errors"
	"log/slog"
	"strings"
	"sync"
	"time"

	jobs "github.com/wenzhengcheng/115-media-hub/backend/internal/domain/jobs"
	domain "github.com/wenzhengcheng/115-media-hub/backend/internal/domain/notifications"
)

var (
	ErrInvalid  = domain.ErrInvalid
	ErrNotFound = domain.ErrNotFound
)

// Repository 定义通知持久化边界。
type Repository interface {
	Create(context.Context, domain.Notification) (domain.Notification, bool, error)
	List(context.Context, domain.Page) (domain.ListResult, error)
	MarkRead(context.Context, string, time.Time) (domain.Notification, error)
	MarkAllRead(context.Context, time.Time) ([]domain.Notification, error)
}

// Service 提供通知创建、读取和状态变更，并维护有界订阅。
type Service struct {
	repo        Repository
	logger      *slog.Logger
	mu          sync.Mutex
	subscribers map[chan domain.Event]struct{}
	closed      bool
}

// New 构造通知服务。
func New(repo Repository, logger *slog.Logger) *Service {
	return &Service{repo: repo, logger: logger.With("module", "notifications"), subscribers: make(map[chan domain.Event]struct{})}
}

// ObserveTask 将任务终态映射为幂等通知；重复观察只返回已有记录。
func (s *Service) ObserveTask(ctx context.Context, job jobs.Job) {
	if job.Outcome == nil {
		return
	}
	outcome := *job.Outcome
	kind, level, title, message := "task.completed", domain.Success, "任务已完成", "任务已成功完成"
	switch outcome {
	case jobs.PartialFailure:
		kind, level, title, message = "task.partial_failure", domain.Warning, "任务部分完成", "任务已完成，但有部分条目处理失败"
	case jobs.Failure:
		kind, level, title, message = "task.failed", domain.Error, "任务失败", "任务执行失败"
	}
	target := "/tasks/" + job.ID
	n := domain.Notification{ID: rand.Text(), Kind: kind, Level: level, Title: title, Message: message, SourceType: "task", SourceID: job.ID, TargetPath: &target, DedupeKey: "task:" + job.ID + ":" + string(outcome), CreatedAt: time.Now().UTC()}
	saved, created, err := s.repo.Create(ctx, n)
	if err != nil {
		s.logger.ErrorContext(ctx, "notification creation failed", "operation", "observe_task", "job_id", job.ID, "outcome", "failed", "error_code", "notification_create_failed")
		return
	}
	if created {
		s.publish(domain.Event{ID: saved.ID, Change: "created", SourceType: saved.SourceType, SourceID: saved.SourceID})
	}
}

// List 查询最近通知并返回未读总数。
func (s *Service) List(ctx context.Context, page domain.Page) (domain.ListResult, error) {
	if page.Limit < 0 || page.Limit > 200 || (page.Cursor != "" && (len(page.Cursor) > 256 || strings.ContainsRune(page.Cursor, 0))) {
		return domain.ListResult{}, ErrInvalid
	}
	if page.Limit == 0 {
		page.Limit = 50
	}
	return s.repo.List(ctx, page)
}

// MarkRead 幂等标记单条通知已读。
func (s *Service) MarkRead(ctx context.Context, id string) (domain.Notification, error) {
	if id == "" || len(id) > 128 {
		return domain.Notification{}, ErrInvalid
	}
	n, err := s.repo.MarkRead(ctx, id, time.Now().UTC())
	if err == nil {
		s.publish(domain.Event{ID: n.ID, Change: "updated", SourceType: n.SourceType, SourceID: n.SourceID})
	}
	return n, err
}

// MarkAllRead 幂等标记全部未读通知已读。
func (s *Service) MarkAllRead(ctx context.Context) (int64, error) {
	ids, err := s.repo.MarkAllRead(ctx, time.Now().UTC())
	if err == nil {
		for _, item := range ids {
			s.publish(domain.Event{ID: item.ID, Change: "updated", SourceType: item.SourceType, SourceID: item.SourceID})
		}
	}
	return int64(len(ids)), err
}

// Subscribe 创建有界订阅；慢订阅会被断开，客户端应重新查询历史。
func (s *Service) Subscribe() (<-chan domain.Event, func(), error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || len(s.subscribers) >= 64 {
		return nil, func() {}, errors.New("notification stream unavailable")
	}
	ch := make(chan domain.Event, 32)
	s.subscribers[ch] = struct{}{}
	return ch, func() { s.mu.Lock(); defer s.mu.Unlock(); s.remove(ch) }, nil
}

// Stop 关闭所有通知订阅。
func (s *Service) Stop() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.closed = true
	for ch := range s.subscribers {
		s.remove(ch)
	}
}

func (s *Service) publish(event domain.Event) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for ch := range s.subscribers {
		select {
		case ch <- event:
		default:
			s.remove(ch)
		}
	}
}
func (s *Service) remove(ch chan domain.Event) {
	if _, ok := s.subscribers[ch]; ok {
		delete(s.subscribers, ch)
		close(ch)
	}
}
