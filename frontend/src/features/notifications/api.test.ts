import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { ApiError } from "@/lib/api/errors";
import { server } from "@/test/server";

import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "./api";
import {
  formatNotificationSource,
  formatNotificationTime,
  formatUnreadAriaLabel,
  formatUnreadBadge,
  isSafeTargetPath,
} from "./notification-labels";

const sampleItem = {
  id: "notif-1",
  kind: "task.completed",
  level: "success" as const,
  title: "任务已完成",
  message: "任务已成功完成",
  source_type: "task",
  source_id: "job-101",
  target_path: "/tasks/job-101",
  created_at: "2026-11-28T06:00:00Z",
  read_at: null,
};

describe("notifications api", () => {
  it("查询通知列表并透传分页参数", async () => {
    let capturedLimit: string | null = null;
    let capturedCursor: string | null = null;
    server.use(
      http.get("/api/v1/notifications", ({ request }) => {
        const url = new URL(request.url);
        capturedLimit = url.searchParams.get("limit");
        capturedCursor = url.searchParams.get("cursor");
        return HttpResponse.json({
          items: [sampleItem],
          next_cursor: "cursor-2",
          unread_count: 3,
        });
      }),
    );

    const page = await listNotifications({ limit: 20, cursor: "cursor-1" });
    expect(capturedLimit).toBe("20");
    expect(capturedCursor).toBe("cursor-1");
    expect(page).toEqual({
      items: [sampleItem],
      next_cursor: "cursor-2",
      unread_count: 3,
    });
  });

  it("拒绝无效的通知列表载荷", async () => {
    server.use(
      http.get("/api/v1/notifications", () =>
        HttpResponse.json({
          items: [{ ...sampleItem, level: "critical" }],
          next_cursor: null,
          unread_count: 1,
        }),
      ),
    );

    await expect(listNotifications()).rejects.toMatchObject({
      code: "invalid_response",
    });
  });

  it("拒绝负数未读数或非法时间的响应", async () => {
    server.use(
      http.get("/api/v1/notifications", () =>
        HttpResponse.json({
          items: [{ ...sampleItem, created_at: "not-a-date" }],
          next_cursor: null,
          unread_count: 1,
        }),
      ),
    );

    await expect(listNotifications()).rejects.toBeInstanceOf(ApiError);
  });

  it("标记单条已读时携带 CSRF 头并校验返回对象", async () => {
    let csrfHeader: string | null = null;
    server.use(
      http.patch("/api/v1/notifications/notif-1/read", ({ request }) => {
        csrfHeader = request.headers.get("X-CSRF-Token");
        return HttpResponse.json({
          ...sampleItem,
          read_at: "2026-11-28T06:05:00Z",
        });
      }),
    );

    const updated = await markNotificationRead("csrf-abc", "notif-1");
    expect(csrfHeader).toBe("csrf-abc");
    expect(updated.read_at).toBe("2026-11-28T06:05:00Z");
  });

  it("全部已读时携带 CSRF 头并返回更新计数", async () => {
    let csrfHeader: string | null = null;
    server.use(
      http.post("/api/v1/notifications/read-all", ({ request }) => {
        csrfHeader = request.headers.get("X-CSRF-Token");
        return HttpResponse.json({ updated_count: 4 });
      }),
    );

    const result = await markAllNotificationsRead("csrf-xyz");
    expect(csrfHeader).toBe("csrf-xyz");
    expect(result).toEqual({ updated_count: 4 });
  });

  it("透传服务端错误码和请求编号", async () => {
    server.use(
      http.patch("/api/v1/notifications/missing/read", () =>
        HttpResponse.json(
          {
            error: {
              code: "not_found",
              message: "通知不存在",
              request_id: "req-404",
            },
          },
          { status: 404 },
        ),
      ),
    );

    await expect(markNotificationRead("csrf", "missing")).rejects.toMatchObject(
      {
        code: "not_found",
        requestId: "req-404",
        status: 404,
      },
    );
  });
});

describe("notification labels", () => {
  it("校验站内安全跳转路径并拒绝外部协议和协议相对路径", () => {
    expect(isSafeTargetPath("/tasks/job-1")).toBe(true);
    expect(isSafeTargetPath("/logs?job_id=job-1")).toBe(true);
    expect(isSafeTargetPath(null)).toBe(false);
    expect(isSafeTargetPath("")).toBe(false);
    expect(isSafeTargetPath("//evil.example/path")).toBe(false);
    expect(isSafeTargetPath("https://evil.example/path")).toBe(false);
    expect(isSafeTargetPath("javascript:alert(1)")).toBe(false);
  });

  it("正确格式化未读徽标、无障碍标签、来源和相对时间", () => {
    expect(formatUnreadBadge(0)).toBe("");
    expect(formatUnreadBadge(7)).toBe("7");
    expect(formatUnreadBadge(120)).toBe("99+");
    expect(formatUnreadAriaLabel(0)).toBe("通知中心");
    expect(formatUnreadAriaLabel(5)).toBe("通知中心，5 条未读");
    expect(formatNotificationSource("task", "task.completed")).toBe("任务中心");
    expect(formatNotificationSource("", "task.failed")).toBe("任务中心");

    const nowMs = Date.parse("2026-11-28T06:10:00Z");
    expect(formatNotificationTime("2026-11-28T06:09:40Z", nowMs).relative).toBe(
      "刚刚",
    );
    expect(formatNotificationTime("2026-11-28T06:05:00Z", nowMs).relative).toBe(
      "5 分钟前",
    );
    expect(formatNotificationTime("2026-11-28T04:10:00Z", nowMs).relative).toBe(
      "2 小时前",
    );
    expect(formatNotificationTime("2026-11-26T06:10:00Z", nowMs).relative).toBe(
      "2 天前",
    );
  });
});
