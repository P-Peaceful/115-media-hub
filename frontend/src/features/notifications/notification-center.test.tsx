import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, describe, expect, it } from "vitest";

import { AuthProvider } from "@/features/auth/auth-provider";
import { TaskEventListener } from "@/features/task-center/task-event-listener";
import { server } from "@/test/server";

import type { NotificationItem } from "./api";
import { NotificationCenter } from "./notification-center";

const authBootstrap = {
  initialized: true,
  authenticated: true,
  administrator: { id: "1", username: "admin" },
  expires_at: "2099-01-01T00:00:00Z",
  csrf_token: "test-csrf-token",
};

const baseNotifications: NotificationItem[] = [
  {
    id: "notif-1",
    kind: "task.partial_failure",
    level: "warning",
    title: "任务部分完成",
    message: "任务已完成，但有部分条目处理失败",
    source_type: "task",
    source_id: "job-101",
    target_path: "/tasks/job-101",
    created_at: "2026-11-28T06:00:00Z",
    read_at: null,
  },
  {
    id: "notif-2",
    kind: "task.completed",
    level: "success",
    title: "任务已完成",
    message: "任务已成功完成",
    source_type: "task",
    source_id: "job-100",
    target_path: "/tasks/job-100",
    created_at: "2026-11-28T05:30:00Z",
    read_at: "2026-11-28T05:35:00Z",
  },
];

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readonly url: string;
  closed = false;
  private listeners = new Map<string, Set<(event: Event) => void>>();

  constructor(url: string | URL) {
    this.url = String(url);
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: (event: Event) => void) {
    const group = this.listeners.get(type) ?? new Set();
    group.add(listener);
    this.listeners.set(type, group);
  }

  removeEventListener(type: string, listener: (event: Event) => void) {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string, event: Event) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }

  close() {
    this.closed = true;
  }
}

const originalEventSource = globalThis.EventSource;

afterEach(() => {
  FakeEventSource.instances = [];
  globalThis.EventSource = originalEventSource;
});

function LocationProbe() {
  const location = useLocation();
  return (
    <span data-testid="location">
      {location.pathname}
      {location.search}
    </span>
  );
}

function renderNotificationCenter(withEventListener = false) {
  server.use(
    http.get("/api/v1/auth/bootstrap", () => HttpResponse.json(authBootstrap)),
  );
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/"]}>
        <AuthProvider>
          {withEventListener ? <TaskEventListener /> : null}
          <NotificationCenter />
          <LocationProbe />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("NotificationCenter", () => {
  it("展示未读计数、列表项、状态筛选和空状态", async () => {
    server.use(
      http.get("/api/v1/notifications", () =>
        HttpResponse.json({
          items: baseNotifications,
          next_cursor: null,
          unread_count: 1,
        }),
      ),
    );

    const user = userEvent.setup();
    renderNotificationCenter();

    const trigger = await screen.findByRole("button", {
      name: "通知中心，1 条未读",
    });
    expect(trigger).toBeVisible();

    await user.click(trigger);

    const dialog = await screen.findByRole("dialog", { name: "通知中心" });
    expect(within(dialog).getByText("任务部分完成")).toBeVisible();
    expect(within(dialog).getByText("任务已完成")).toBeVisible();
    expect(within(dialog).getByText("1 条未读")).toBeVisible();

    await user.click(within(dialog).getByRole("tab", { name: "未读 (1)" }));
    expect(within(dialog).getByText("任务部分完成")).toBeVisible();
    expect(within(dialog).queryByText("任务已完成")).not.toBeInTheDocument();
  });

  it("在未读数超过 99 时展示 99+ 徽标并在空列表时展示空态", async () => {
    server.use(
      http.get("/api/v1/notifications", () =>
        HttpResponse.json({
          items: [],
          next_cursor: null,
          unread_count: 128,
        }),
      ),
    );

    const user = userEvent.setup();
    renderNotificationCenter();

    const trigger = await screen.findByRole("button", {
      name: "通知中心，128 条未读",
    });
    expect(screen.getByText("99+")).toBeInTheDocument();

    await user.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "通知中心" });
    expect(within(dialog).getByText("暂无通知")).toBeVisible();
  });

  it("支持加载状态、错误提示与重试恢复", async () => {
    let releaseRequest = () => {};
    const pendingGate = new Promise<void>((resolve) => {
      releaseRequest = resolve;
    });

    server.use(
      http.get("/api/v1/notifications", async () => {
        await pendingGate;
        return HttpResponse.json(
          {
            error: {
              code: "service_unavailable",
              message: "internal",
              request_id: "req-notif-503",
            },
          },
          { status: 503 },
        );
      }),
    );

    const user = userEvent.setup();
    renderNotificationCenter();

    await user.click(screen.getByRole("button", { name: "通知中心" }));
    const dialog = await screen.findByRole("dialog", { name: "通知中心" });
    expect(within(dialog).getByText("正在加载通知…")).toBeVisible();

    releaseRequest();
    expect(await within(dialog).findByText("通知加载失败")).toBeVisible();
    expect(within(dialog).getByText(/请求编号：req-notif-503/)).toBeVisible();

    server.use(
      http.get("/api/v1/notifications", () =>
        HttpResponse.json({
          items: baseNotifications,
          next_cursor: null,
          unread_count: 1,
        }),
      ),
    );
    await user.click(within(dialog).getByRole("button", { name: "重试" }));
    expect(await within(dialog).findByText("任务部分完成")).toBeVisible();
  });

  it("支持单条已读、全部已读和游标分页加载更多", async () => {
    let items = [...baseNotifications];
    let unreadCount = 2;
    const secondPageItem: NotificationItem = {
      id: "notif-3",
      kind: "task.failed",
      level: "error",
      title: "任务失败",
      message: "目录扫描失败",
      source_type: "task",
      source_id: "job-99",
      target_path: "/tasks/job-99",
      created_at: "2026-11-28T04:00:00Z",
      read_at: null,
    };

    server.use(
      http.get("/api/v1/notifications", ({ request }) => {
        const cursor = new URL(request.url).searchParams.get("cursor");
        if (cursor === "page-2") {
          return HttpResponse.json({
            items: [secondPageItem],
            next_cursor: null,
            unread_count: unreadCount,
          });
        }
        return HttpResponse.json({
          items,
          next_cursor: "page-2",
          unread_count: unreadCount,
        });
      }),
      http.patch("/api/v1/notifications/notif-1/read", () => {
        items = items.map((item) =>
          item.id === "notif-1"
            ? { ...item, read_at: "2026-11-28T06:05:00Z" }
            : item,
        );
        unreadCount = 1;
        return HttpResponse.json(items[0]);
      }),
      http.post("/api/v1/notifications/read-all", () => {
        const now = "2026-11-28T06:06:00Z";
        items = items.map((item) => ({
          ...item,
          read_at: item.read_at ?? now,
        }));
        secondPageItem.read_at = now;
        unreadCount = 0;
        return HttpResponse.json({ updated_count: 1 });
      }),
    );

    const user = userEvent.setup();
    renderNotificationCenter();

    const trigger = await screen.findByRole("button", {
      name: "通知中心，2 条未读",
    });
    await user.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "通知中心" });

    await user.click(within(dialog).getByRole("button", { name: "标为已读" }));
    await waitFor(() => {
      expect(within(dialog).getByText("1 条未读")).toBeVisible();
      expect(
        screen.getByRole("button", {
          name: "通知中心，1 条未读",
          hidden: true,
        }),
      ).toBeInTheDocument();
    });

    await user.click(within(dialog).getByRole("button", { name: "加载更多" }));
    expect(await within(dialog).findByText("任务失败")).toBeVisible();

    await user.click(within(dialog).getByRole("button", { name: "全部已读" }));
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "通知中心", hidden: true }),
      ).toBeInTheDocument();
    });
    expect(
      within(dialog).getByRole("button", { name: "全部已读" }),
    ).toBeDisabled();
  });

  it("点击查看详情会标记已读、关闭面板并跳转到站内路径，且不渲染外部不安全链接", async () => {
    let readCalled = false;
    server.use(
      http.get("/api/v1/notifications", () =>
        HttpResponse.json({
          items: [
            baseNotifications[0]!,
            {
              ...baseNotifications[1]!,
              id: "notif-unsafe",
              title: "外部路径通知",
              target_path: "https://evil.example/phish",
            },
          ],
          next_cursor: null,
          unread_count: 1,
        }),
      ),
      http.patch("/api/v1/notifications/notif-1/read", () => {
        readCalled = true;
        return HttpResponse.json({
          ...baseNotifications[0]!,
          read_at: "2026-11-28T06:05:00Z",
        });
      }),
    );

    const user = userEvent.setup();
    renderNotificationCenter();

    const trigger = await screen.findByRole("button", {
      name: "通知中心，1 条未读",
    });
    await user.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "通知中心" });

    expect(
      within(dialog).getAllByRole("button", { name: "查看详情" }),
    ).toHaveLength(1);

    await user.click(within(dialog).getByRole("button", { name: "查看详情" }));

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent(
        "/tasks/job-101",
      );
    });
    expect(readCalled).toBe(true);
    expect(
      screen.queryByRole("dialog", { name: "通知中心" }),
    ).not.toBeInTheDocument();
  });

  it("收到 SSE notification.created 和重连 open 事件后刷新通知列表", async () => {
    globalThis.EventSource = FakeEventSource as unknown as typeof EventSource;

    let responsePayload = {
      items: [] as NotificationItem[],
      next_cursor: null as string | null,
      unread_count: 0,
    };

    server.use(
      http.get("/api/v1/notifications", () =>
        HttpResponse.json(responsePayload),
      ),
    );

    renderNotificationCenter(true);

    await screen.findByRole("button", { name: "通知中心" });
    expect(FakeEventSource.instances).toHaveLength(1);
    const stream = FakeEventSource.instances[0]!;
    expect(stream.url).toBe("/api/v1/events");

    responsePayload = {
      items: [baseNotifications[0]!],
      next_cursor: null,
      unread_count: 1,
    };

    act(() => {
      stream.emit(
        "notification.created",
        new MessageEvent("notification.created", {
          data: JSON.stringify({
            id: "notif-1",
            change: "created",
            source_type: "task",
            source_id: "job-101",
          }),
        }),
      );
    });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "通知中心，1 条未读" }),
      ).toBeInTheDocument();
    });

    responsePayload = {
      items: [{ ...baseNotifications[0]!, read_at: "2026-11-28T06:08:00Z" }],
      next_cursor: null,
      unread_count: 0,
    };

    act(() => {
      stream.emit("open", new Event("open"));
    });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "通知中心" }),
      ).toBeInTheDocument();
    });
  });
});
