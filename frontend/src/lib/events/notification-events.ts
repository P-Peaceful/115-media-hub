export type NotificationEventChange = "created" | "updated";

export type NotificationEventKind =
  "notification.created" | "notification.updated";

export type NotificationEvent = {
  id: string;
  change: NotificationEventChange;
  source_type: string;
  source_id: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function decodeNotificationEvent(
  event: Event,
  expectedChange?: NotificationEventChange,
): NotificationEvent | null {
  if (!(event instanceof MessageEvent) || typeof event.data !== "string") {
    return null;
  }
  try {
    const value: unknown = JSON.parse(event.data);
    if (!isRecord(value)) return null;
    if (
      typeof value.id !== "string" ||
      typeof value.source_type !== "string" ||
      typeof value.source_id !== "string"
    ) {
      return null;
    }
    if (value.change !== "created" && value.change !== "updated") {
      return null;
    }
    if (expectedChange && value.change !== expectedChange) {
      return null;
    }
    if (value.change === "created" && value.id.length === 0) {
      return null;
    }
    return {
      id: value.id,
      change: value.change,
      source_type: value.source_type,
      source_id: value.source_id,
    };
  } catch {
    return null;
  }
}
