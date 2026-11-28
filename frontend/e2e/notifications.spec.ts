import { expect, test } from "@playwright/test";

type NotificationRecord = {
  id: string;
  kind: string;
  level: "info" | "success" | "warning" | "error";
  title: string;
  message: string;
  source_type: string;
  source_id: string;
  target_path: string | null;
  created_at: string;
  read_at: string | null;
};

function createInitialNotifications(): NotificationRecord[] {
  return [
    {
      id: "notif-1",
      kind: "task.partial_failure",
      level: "warning",
      title: "任务部分完成",
      message: "电影库全量同步完成，但有 2 个文件处理失败",
      source_type: "task",
      source_id: "task-1",
      target_path: "/tasks/task-1",
      created_at: "2026-11-28T06:00:00Z",
      read_at: null,
    },
    {
      id: "notif-2",
      kind: "task.completed",
      level: "success",
      title: "任务已完成",
      message: "电视剧库扫描已成功完成",
      source_type: "task",
      source_id: "task-2",
      target_path: "/tasks/task-2",
      created_at: "2026-11-28T05:30:00Z",
      read_at: "2026-11-28T05:35:00Z",
    },
  ];
}

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/auth/bootstrap", (route) =>
    route.fulfill({
      json: {
        initialized: true,
        authenticated: true,
        administrator: { id: "1", username: "admin" },
        expires_at: "2099-01-01T00:00:00Z",
        csrf_token: "e2e-csrf-token",
      },
    }),
  );
  await page.route("**/api/v1/settings/115/details", (route) =>
    route.fulfill({
      json: {
        status: "unconfigured",
        profile: null,
        space: null,
        space_status: "unavailable",
        devices: [],
        devices_status: "unavailable",
      },
    }),
  );
  await page.route("**/api/v1/system/status", (route) =>
    route.fulfill({ json: { uptime_seconds: 3600, version: "dev" } }),
  );
  await page.route("**/health/ready", (route) =>
    route.fulfill({ json: { status: "ok" } }),
  );
  await page.route("**/api/v1/events", (route) =>
    route.fulfill({ status: 204 }),
  );
});

test("全局通知中心支持跨页面追溯、刷新保留、单条已读跳转与全部已读", async ({
  page,
}) => {
  let notifications = createInitialNotifications();

  await page.route("**/api/v1/notifications**", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (
      request.method() === "GET" &&
      url.pathname === "/api/v1/notifications"
    ) {
      const unreadCount = notifications.filter(
        (item) => item.read_at === null,
      ).length;
      return route.fulfill({
        json: {
          items: notifications,
          next_cursor: null,
          unread_count: unreadCount,
        },
      });
    }
    if (
      request.method() === "PATCH" &&
      url.pathname === "/api/v1/notifications/notif-1/read"
    ) {
      notifications = notifications.map((item) =>
        item.id === "notif-1"
          ? { ...item, read_at: "2026-11-28T06:10:00Z" }
          : item,
      );
      return route.fulfill({ json: notifications[0] });
    }
    if (
      request.method() === "POST" &&
      url.pathname === "/api/v1/notifications/read-all"
    ) {
      const updatedCount = notifications.filter(
        (item) => item.read_at === null,
      ).length;
      notifications = notifications.map((item) => ({
        ...item,
        read_at: item.read_at ?? "2026-11-28T06:12:00Z",
      }));
      return route.fulfill({ json: { updated_count: updatedCount } });
    }
    return route.fallback();
  });

  await page.route("**/api/v1/tasks/task-1", (route) =>
    route.fulfill({
      json: {
        id: "task-1",
        type: "strm",
        library_id: "lib-1",
        library_name: "电影库",
        source: "manual",
        schedule_id: null,
        parent_id: null,
        status: "completed",
        outcome: "partial_failure",
        created_at: "2026-11-28T05:58:00Z",
        started_at: "2026-11-28T05:58:10Z",
        finished_at: "2026-11-28T06:00:00Z",
        duration_ms: 110000,
        progress_percent: 100,
        speed_bytes_per_second: null,
        current_file: null,
        total_items: 10,
        succeeded_items: 8,
        failed_items: 2,
        skipped_items: 0,
        actions: [],
      },
    }),
  );
  await page.route("**/api/v1/tasks/task-1/failures**", (route) =>
    route.fulfill({ json: { items: [], next_cursor: null } }),
  );
  await page.route("**/api/v1/tasks/task-1/logs**", (route) =>
    route.fulfill({ json: { items: [], next_cursor: null } }),
  );

  await page.goto("/");

  const trigger = page.getByRole("button", { name: "通知中心，1 条未读" });
  await expect(trigger).toBeVisible();
  await trigger.click();

  const dialog = page.getByRole("dialog", { name: "通知中心" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("任务部分完成")).toBeVisible();
  await expect(
    dialog.getByText("电影库全量同步完成，但有 2 个文件处理失败"),
  ).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.reload();
  await expect(
    page.getByRole("button", { name: "通知中心，1 条未读" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "通知中心，1 条未读" }).click();
  const reopened = page.getByRole("dialog", { name: "通知中心" });
  await reopened.getByRole("button", { name: "查看详情" }).first().click();

  await expect(page).toHaveURL(/\/tasks\/task-1$/);
  await expect(page.getByRole("button", { name: "通知中心" })).toBeVisible();

  notifications = [
    {
      id: "notif-3",
      kind: "task.failed",
      level: "error",
      title: "任务失败",
      message: "媒体库扫描遇到异常",
      source_type: "task",
      source_id: "task-3",
      target_path: "/tasks/task-3",
      created_at: "2026-11-28T06:15:00Z",
      read_at: null,
    },
    ...notifications,
  ];

  await page.getByRole("button", { name: "通知中心" }).click();
  const afterReturn = page.getByRole("dialog", { name: "通知中心" });
  await afterReturn.getByRole("button", { name: "刷新通知" }).click();
  await expect(afterReturn.getByText("任务失败")).toBeVisible();
  await afterReturn.getByRole("button", { name: "全部已读" }).click();
  await expect(
    afterReturn.getByText("全部已读", { exact: true }).first(),
  ).toBeVisible();
  await expect(
    afterReturn.getByRole("button", { name: "全部已读" }),
  ).toBeDisabled();
});

test("SSE 推送 notification.created 后自动更新未读角标与通知列表", async ({
  page,
}) => {
  let delivered = false;
  let sendEvent = () => {};
  const ready = new Promise<void>((resolve) => {
    sendEvent = resolve;
  });

  await page.route("**/api/v1/events", async (route) => {
    if (delivered) return route.fulfill({ status: 204 });
    await ready;
    delivered = true;
    return route.fulfill({
      contentType: "text/event-stream",
      body: 'event: notification.created\ndata: {"id":"notif-live","change":"created","source_type":"task","source_id":"task-9"}\n\n',
    });
  });

  await page.route("**/api/v1/notifications**", (route) =>
    route.fulfill({
      json: {
        items: delivered
          ? [
              {
                id: "notif-live",
                kind: "task.completed",
                level: "success",
                title: "实时任务已完成",
                message: "实时同步已成功完成",
                source_type: "task",
                source_id: "task-9",
                target_path: "/tasks/task-9",
                created_at: "2026-11-28T06:20:00Z",
                read_at: null,
              },
            ]
          : [],
        next_cursor: null,
        unread_count: delivered ? 1 : 0,
      },
    }),
  );

  await page.goto("/");
  await expect(page.getByRole("button", { name: "通知中心" })).toBeVisible();

  sendEvent();

  const updatedTrigger = page.getByRole("button", {
    name: "通知中心，1 条未读",
  });
  await expect(updatedTrigger).toBeVisible();
  await updatedTrigger.click();
  await expect(
    page.getByRole("dialog", { name: "通知中心" }).getByText("实时任务已完成"),
  ).toBeVisible();
});

test("通知面板在明暗主题切换与窄屏视口下正常展示", async ({ page }) => {
  await page.route("**/api/v1/notifications**", (route) =>
    route.fulfill({
      json: {
        items: createInitialNotifications(),
        next_cursor: null,
        unread_count: 1,
      },
    }),
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");

  const trigger = page.getByRole("button", { name: "通知中心，1 条未读" });
  await expect(trigger).toBeVisible();
  await trigger.click();

  const dialog = page.getByRole("dialog", { name: "通知中心" });
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeLessThanOrEqual(390);

  await page.keyboard.press("Escape");

  const theme = page.locator("html");
  const wasDark = (await theme.getAttribute("data-theme")) === "dark";
  await page
    .getByRole("button", {
      name: wasDark ? "切换到亮色主题" : "切换到暗色主题",
    })
    .click();
  await expect(theme).toHaveAttribute("data-theme", wasDark ? "light" : "dark");

  await trigger.click();
  await expect(dialog).toBeVisible();
  const overlayColors = await dialog.evaluate((el) => ({
    overlay: getComputedStyle(el).getPropertyValue("--overlay"),
    root: getComputedStyle(document.documentElement).getPropertyValue(
      "--overlay",
    ),
  }));
  expect(overlayColors.overlay).toBe(overlayColors.root);
});
