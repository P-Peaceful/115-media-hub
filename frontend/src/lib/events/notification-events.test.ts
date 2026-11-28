import { describe, expect, it } from "vitest";

import { decodeNotificationEvent } from "./notification-events";

describe("decodeNotificationEvent", () => {
  it("解码有效的 notification.created 事件", () => {
    const event = new MessageEvent("notification.created", {
      data: JSON.stringify({
        id: "notif-1",
        change: "created",
        source_type: "task",
        source_id: "job-42",
      }),
    });

    expect(decodeNotificationEvent(event, "created")).toEqual({
      id: "notif-1",
      change: "created",
      source_type: "task",
      source_id: "job-42",
    });
  });

  it("解码全部已读触发的空 id notification.updated 事件", () => {
    const event = new MessageEvent("notification.updated", {
      data: JSON.stringify({
        id: "",
        change: "updated",
        source_type: "",
        source_id: "",
      }),
    });

    expect(decodeNotificationEvent(event, "updated")).toEqual({
      id: "",
      change: "updated",
      source_type: "",
      source_id: "",
    });
  });

  it("拒绝缺少 id 的 created 事件或变化类型不匹配的事件", () => {
    const emptyCreated = new MessageEvent("notification.created", {
      data: JSON.stringify({
        id: "",
        change: "created",
        source_type: "task",
        source_id: "job-1",
      }),
    });
    const mismatched = new MessageEvent("notification.created", {
      data: JSON.stringify({
        id: "notif-1",
        change: "updated",
        source_type: "task",
        source_id: "job-1",
      }),
    });

    expect(decodeNotificationEvent(emptyCreated, "created")).toBeNull();
    expect(decodeNotificationEvent(mismatched, "created")).toBeNull();
  });

  it("安全忽略非 MessageEvent、无效 JSON 和未知字段形状", () => {
    expect(
      decodeNotificationEvent(new Event("notification.created")),
    ).toBeNull();
    expect(
      decodeNotificationEvent(
        new MessageEvent("notification.created", { data: "{not-json" }),
      ),
    ).toBeNull();
    expect(
      decodeNotificationEvent(
        new MessageEvent("notification.created", {
          data: JSON.stringify({
            id: "notif-1",
            change: "deleted",
            source_type: "task",
            source_id: "job-1",
          }),
        }),
      ),
    ).toBeNull();
  });
});
