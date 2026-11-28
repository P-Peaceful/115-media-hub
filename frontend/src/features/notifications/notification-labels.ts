export const notificationLevels = [
  "info",
  "success",
  "warning",
  "error",
] as const;

export type NotificationLevel = (typeof notificationLevels)[number];

export const notificationLevelMeta: Record<
  NotificationLevel,
  {
    label: string;
    color: "accent" | "success" | "warning" | "danger";
  }
> = {
  info: { label: "提示", color: "accent" },
  success: { label: "成功", color: "success" },
  warning: { label: "警告", color: "warning" },
  error: { label: "失败", color: "danger" },
};

const sourceLabels: Record<string, string> = {
  task: "任务中心",
  schedule: "定时计划",
  library: "媒体库",
  strm: "STRM 管理",
  logs: "运行日志",
  system: "系统",
};

const absoluteFormatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export function isNotificationLevel(
  value: unknown,
): value is NotificationLevel {
  return (
    typeof value === "string" &&
    (notificationLevels as readonly string[]).includes(value)
  );
}

export function formatNotificationSource(
  sourceType: string,
  kind: string,
): string {
  if (sourceType in sourceLabels) {
    return sourceLabels[sourceType] ?? "系统";
  }
  if (kind.startsWith("task.")) return "任务中心";
  return sourceType.trim() ? sourceType : "系统";
}

export function isSafeTargetPath(path: string | null): path is string {
  if (typeof path !== "string" || path.length === 0) return false;
  return /^\/(?!\/)[^\r\n\\]*$/.test(path);
}

export function formatUnreadBadge(count: number): string {
  if (count <= 0) return "";
  return count > 99 ? "99+" : String(count);
}

export function formatUnreadAriaLabel(count: number): string {
  if (count <= 0) return "通知中心";
  return `通知中心，${count} 条未读`;
}

export function formatNotificationTime(
  iso: string,
  nowMs = Date.now(),
): { relative: string; absolute: string } {
  const instant = new Date(iso);
  const timeMs = instant.getTime();
  if (Number.isNaN(timeMs)) {
    return { relative: iso, absolute: iso };
  }
  const absolute = absoluteFormatter.format(instant);
  const diffSeconds = Math.floor((nowMs - timeMs) / 1000);
  if (diffSeconds < 0) {
    return { relative: absolute, absolute };
  }
  if (diffSeconds < 60) {
    return { relative: "刚刚", absolute };
  }
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) {
    return { relative: `${diffMinutes} 分钟前`, absolute };
  }
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return { relative: `${diffHours} 小时前`, absolute };
  }
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) {
    return { relative: `${diffDays} 天前`, absolute };
  }
  return { relative: absolute, absolute };
}
