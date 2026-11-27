// notifications.go：提供通知查询与已读状态变更 HTTP 入口，并映射稳定错误响应。

package http

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"

	domain "github.com/wenzhengcheng/115-media-hub/backend/internal/domain/notifications"
	"github.com/wenzhengcheng/115-media-hub/backend/internal/http/generated"
	service "github.com/wenzhengcheng/115-media-hub/backend/internal/service/notifications"
)

type notificationHandler struct{ service *service.Service }

// register 注册通知列表和已读状态接口。
func (h *notificationHandler) register(r *gin.Engine) {
	r.GET("/api/v1/notifications", h.list)
	r.PATCH("/api/v1/notifications/:id/read", h.markRead)
	r.POST("/api/v1/notifications/read-all", h.markAllRead)
}

func (h *notificationHandler) list(c *gin.Context) {
	limit, cursor, ok := notificationPage(c)
	if !ok {
		return
	}
	result, err := h.service.List(c.Request.Context(), domain.Page{Limit: limit, Cursor: cursor})
	if err != nil {
		writeNotificationError(c, err)
		return
	}
	items := make([]generated.Notification, 0, len(result.Items))
	for _, item := range result.Items {
		items = append(items, notificationResponse(item))
	}
	c.JSON(http.StatusOK, generated.NotificationPage{Items: items, NextCursor: result.NextCursor, UnreadCount: result.UnreadCount})
}
func (h *notificationHandler) markRead(c *gin.Context) {
	item, err := h.service.MarkRead(c.Request.Context(), c.Param("id"))
	if err != nil {
		writeNotificationError(c, err)
		return
	}
	c.JSON(http.StatusOK, notificationResponse(item))
}
func (h *notificationHandler) markAllRead(c *gin.Context) {
	count, err := h.service.MarkAllRead(c.Request.Context())
	if err != nil {
		writeNotificationError(c, err)
		return
	}
	c.JSON(http.StatusOK, generated.NotificationReadAllResponse{UpdatedCount: count})
}

func notificationPage(c *gin.Context) (int, string, bool) {
	limit := 50
	if value, exists := c.GetQuery("limit"); exists {
		parsed, err := strconv.Atoi(value)
		if err != nil || parsed < 1 || parsed > 200 {
			writeError(c, http.StatusBadRequest, generated.ValidationFailed, "通知分页参数无效")
			return 0, "", false
		}
		limit = parsed
	}
	cursor := c.Query("cursor")
	if len(cursor) > 256 {
		writeError(c, http.StatusBadRequest, generated.ValidationFailed, "通知游标无效")
		return 0, "", false
	}
	return limit, cursor, true
}
func writeNotificationError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, service.ErrInvalid):
		writeError(c, http.StatusBadRequest, generated.ValidationFailed, "通知请求无效")
	case errors.Is(err, service.ErrNotFound):
		writeError(c, http.StatusNotFound, generated.NotFound, "通知不存在")
	case errors.Is(err, contextCanceled(c)):
		c.Abort()
	default:
		writeError(c, http.StatusServiceUnavailable, generated.ServiceUnavailable, "通知中心暂时不可用")
	}
}
func contextCanceled(c *gin.Context) error { return c.Request.Context().Err() }
func notificationResponse(item domain.Notification) generated.Notification {
	return generated.Notification{Id: item.ID, Kind: item.Kind, Level: generated.NotificationLevel(item.Level), Title: item.Title, Message: item.Message, SourceType: item.SourceType, SourceId: item.SourceID, TargetPath: item.TargetPath, CreatedAt: item.CreatedAt.UTC(), ReadAt: item.ReadAt}
}
