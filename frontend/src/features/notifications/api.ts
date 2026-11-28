import { requestJson } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";

import type { NotificationLevel } from "./notification-labels";
import { isNotificationLevel } from "./notification-labels";

export type NotificationItem = {
  id: string;
  kind: string;
  level: NotificationLevel;
  title: string;
  message: string;
  source_type: string;
  source_id: string;
  target_path: string | null;
  created_at: string;
  read_at: string | null;
};

export type NotificationPage = {
  items: NotificationItem[];
  next_cursor: string | null;
  unread_count: number;
};

export type NotificationReadAllResponse = {
  updated_count: number;
};

export type ListNotificationsParams = {
  limit?: number;
  cursor?: string;
  signal?: AbortSignal;
};

const base = "/api/v1/notifications";

const invalidResponse = () =>
  new ApiError("invalid_response", "服务返回了无效响应，请稍后重试。");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isIsoTime(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isNullableIsoTime(value: unknown): value is string | null {
  return value === null || isIsoTime(value);
}

export function isNotificationItem(value: unknown): value is NotificationItem {
  if (!isRecord(value)) return false;
  if (typeof value.id !== "string" || value.id.length === 0) return false;
  if (typeof value.kind !== "string" || value.kind.length === 0) return false;
  if (!isNotificationLevel(value.level)) return false;
  if (typeof value.title !== "string") return false;
  if (typeof value.message !== "string") return false;
  if (typeof value.source_type !== "string") return false;
  if (typeof value.source_id !== "string") return false;
  if (!isNullableString(value.target_path)) return false;
  if (!isIsoTime(value.created_at)) return false;
  if (!isNullableIsoTime(value.read_at)) return false;
  return true;
}

export function isNotificationPage(value: unknown): value is NotificationPage {
  if (!isRecord(value)) return false;
  if (!Array.isArray(value.items) || !value.items.every(isNotificationItem)) {
    return false;
  }
  if (!isNullableString(value.next_cursor)) return false;
  if (!isCount(value.unread_count)) return false;
  return true;
}

export function isNotificationReadAllResponse(
  value: unknown,
): value is NotificationReadAllResponse {
  return isRecord(value) && isCount(value.updated_count);
}

export async function listNotifications(
  params: ListNotificationsParams = {},
): Promise<NotificationPage> {
  const query = new URLSearchParams();
  if (params.limit !== undefined) {
    query.set("limit", String(params.limit));
  }
  if (params.cursor) {
    query.set("cursor", params.cursor);
  }
  const suffix = query.toString();
  const path = suffix ? `${base}?${suffix}` : base;
  const payload = await requestJson(
    path,
    params.signal ? { signal: params.signal } : {},
  );
  if (!isNotificationPage(payload)) throw invalidResponse();
  return payload;
}

export async function markNotificationRead(
  csrfToken: string,
  id: string,
): Promise<NotificationItem> {
  const payload = await requestJson(`${base}/${encodeURIComponent(id)}/read`, {
    method: "PATCH",
    headers: { "X-CSRF-Token": csrfToken },
  });
  if (!isNotificationItem(payload)) throw invalidResponse();
  return payload;
}

export async function markAllNotificationsRead(
  csrfToken: string,
): Promise<NotificationReadAllResponse> {
  const payload = await requestJson(`${base}/read-all`, {
    method: "POST",
    headers: { "X-CSRF-Token": csrfToken },
  });
  if (!isNotificationReadAllResponse(payload)) throw invalidResponse();
  return payload;
}
