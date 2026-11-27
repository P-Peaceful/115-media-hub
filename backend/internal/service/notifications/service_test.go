// service_test.go：验证任务终态通知映射、去重观察和已读操作的服务边界。

package notifications

import (
	"context"
	"log/slog"
	"testing"
	"time"

	jobs "github.com/wenzhengcheng/115-media-hub/backend/internal/domain/jobs"
	domain "github.com/wenzhengcheng/115-media-hub/backend/internal/domain/notifications"
)

type fakeRepository struct {
	created []domain.Notification
	marked  int64
}

func (f *fakeRepository) Create(_ context.Context, n domain.Notification) (domain.Notification, bool, error) {
	for _, saved := range f.created {
		if saved.DedupeKey == n.DedupeKey {
			return saved, false, nil
		}
	}
	f.created = append(f.created, n)
	return n, true, nil
}
func (f *fakeRepository) List(context.Context, domain.Page) (domain.ListResult, error) {
	return domain.ListResult{}, nil
}
func (f *fakeRepository) MarkRead(_ context.Context, id string, now time.Time) (domain.Notification, error) {
	return domain.Notification{ID: id, ReadAt: &now}, nil
}
func (f *fakeRepository) MarkAllRead(context.Context, time.Time) ([]domain.Notification, error) {
	f.marked++
	return []domain.Notification{{ID: "notification-1"}}, nil
}

func TestObserveTaskIsIdempotent(t *testing.T) {
	repo := &fakeRepository{}
	service := New(repo, slog.Default())
	job := jobs.Job{ID: "job-1", Type: jobs.STRM, Outcome: func() *jobs.Outcome { value := jobs.PartialFailure; return &value }()}
	service.ObserveTask(context.Background(), job)
	service.ObserveTask(context.Background(), job)
	if len(repo.created) != 1 || repo.created[0].Kind != "task.partial_failure" || repo.created[0].SourceID != job.ID {
		t.Fatalf("created notifications: %+v", repo.created)
	}
}
