import {
  Alert,
  Badge,
  Button,
  Chip,
  EmptyState,
  Popover,
  Spinner,
  Tabs,
} from "@heroui/react";
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  ExternalLink,
  Info,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { ApiError } from "@/lib/api/errors";

import type { NotificationItem } from "./api";
import type { NotificationLevel } from "./notification-labels";
import {
  formatNotificationSource,
  formatNotificationTime,
  formatUnreadAriaLabel,
  formatUnreadBadge,
  isSafeTargetPath,
  notificationLevelMeta,
} from "./notification-labels";
import {
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotificationList,
} from "./queries";

type NotificationFilter = "all" | "unread";

function getErrorCopy(error: unknown): { message: string; requestId?: string } {
  if (error instanceof ApiError) {
    const message =
      error.code === "not_found"
        ? "该通知不存在或已更新，请刷新后重试。"
        : error.message;
    return error.requestId
      ? { message, requestId: error.requestId }
      : { message };
  }
  return { message: "通知加载失败，请稍后重试。" };
}

function LevelIcon({ level }: { level: NotificationLevel }) {
  switch (level) {
    case "success":
      return (
        <CheckCircle2
          aria-hidden="true"
          className="size-4 shrink-0 text-success"
        />
      );
    case "warning":
      return (
        <AlertTriangle
          aria-hidden="true"
          className="size-4 shrink-0 text-warning"
        />
      );
    case "error":
      return (
        <XCircle aria-hidden="true" className="size-4 shrink-0 text-danger" />
      );
    case "info":
      return (
        <Info aria-hidden="true" className="size-4 shrink-0 text-accent" />
      );
  }
}

type NotificationRowProps = {
  item: NotificationItem;
  isMarkingRead: boolean;
  isBulkUpdating: boolean;
  onMarkRead: (id: string) => void;
  onOpenTarget: (item: NotificationItem) => void;
};

function NotificationRow({
  item,
  isMarkingRead,
  isBulkUpdating,
  onMarkRead,
  onOpenTarget,
}: NotificationRowProps) {
  const isUnread = item.read_at === null;
  const levelMeta = notificationLevelMeta[item.level];
  const sourceLabel = formatNotificationSource(item.source_type, item.kind);
  const formattedTime = formatNotificationTime(item.created_at);
  const hasTarget = isSafeTargetPath(item.target_path);

  return (
    <li
      className={`flex flex-col gap-2 px-4 py-3 transition-colors ${
        isUnread ? "bg-surface-secondary/70" : "bg-transparent"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <LevelIcon level={item.level} />
          <Chip size="sm" variant="soft" color={levelMeta.color}>
            {levelMeta.label}
          </Chip>
          <span className="truncate text-xs text-muted">{sourceLabel}</span>
          {isUnread ? (
            <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent">
              <span
                aria-hidden="true"
                className="inline-block size-1.5 rounded-full bg-accent"
              />
              未读
            </span>
          ) : null}
        </div>
        <time
          dateTime={item.created_at}
          title={formattedTime.absolute}
          className="shrink-0 text-xs text-muted"
        >
          {formattedTime.relative}
        </time>
      </div>

      <div className="flex flex-col gap-1">
        <p className="wrap-anywhere text-sm font-medium text-foreground">
          {item.title}
        </p>
        {item.message ? (
          <p className="wrap-anywhere text-xs leading-5 text-muted">
            {item.message}
          </p>
        ) : null}
      </div>

      {hasTarget || isUnread ? (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {hasTarget ? (
            <Button
              size="sm"
              variant="secondary"
              onPress={() => {
                onOpenTarget(item);
              }}
            >
              查看详情
              <ExternalLink aria-hidden="true" className="size-3.5" />
            </Button>
          ) : null}
          {isUnread ? (
            <Button
              size="sm"
              variant="ghost"
              isPending={isMarkingRead}
              isDisabled={isMarkingRead || isBulkUpdating}
              onPress={() => {
                onMarkRead(item.id);
              }}
            >
              <Check aria-hidden="true" className="size-3.5" />
              标为已读
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export function NotificationCenter() {
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const [pendingItemId, setPendingItemId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);

  const notifications = useNotificationList();
  const markRead = useMarkNotificationRead();
  const markAllRead = useMarkAllNotificationsRead();

  const { items, unreadCount } = notifications;
  const visibleItems =
    filter === "unread" ? items.filter((item) => item.read_at === null) : items;
  const badgeText = formatUnreadBadge(unreadCount);

  function handleOpenChange(nextOpen: boolean) {
    setIsOpen(nextOpen);
    if (nextOpen) {
      setActionError(null);
      if (notifications.isError || notifications.isStale) {
        void notifications.refetch();
      }
    }
  }

  async function handleMarkRead(id: string) {
    setActionError(null);
    setPendingItemId(id);
    try {
      await markRead.mutateAsync(id);
    } catch (error) {
      setActionError(error);
    } finally {
      setPendingItemId((current) => (current === id ? null : current));
    }
  }

  async function handleMarkAllRead() {
    setActionError(null);
    try {
      await markAllRead.mutateAsync();
    } catch (error) {
      setActionError(error);
    }
  }

  function handleOpenTarget(item: NotificationItem) {
    if (!isSafeTargetPath(item.target_path)) return;
    if (item.read_at === null) {
      markRead.mutate(item.id);
    }
    setIsOpen(false);
    void navigate(item.target_path);
  }

  const queryErrorCopy = notifications.isError
    ? getErrorCopy(notifications.error)
    : null;
  const actionErrorCopy = actionError ? getErrorCopy(actionError) : null;

  return (
    <Popover isOpen={isOpen} onOpenChange={handleOpenChange}>
      <Badge.Anchor>
        <Button
          variant="ghost"
          isIconOnly
          aria-label={formatUnreadAriaLabel(unreadCount)}
        >
          <Bell aria-hidden="true" className="size-5" />
        </Button>
        {unreadCount > 0 ? (
          <Badge
            color="danger"
            size="sm"
            placement="top-right"
            aria-hidden="true"
          >
            {badgeText}
          </Badge>
        ) : null}
      </Badge.Anchor>

      <Popover.Content
        placement="bottom end"
        className="w-[min(25rem,calc(100vw-1.5rem))] p-0"
      >
        <Popover.Dialog
          aria-label="通知中心"
          className="flex max-h-[min(34rem,calc(100vh-5rem))] flex-col overflow-hidden p-0"
        >
          <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <Popover.Heading className="text-base font-semibold text-foreground">
                通知中心
              </Popover.Heading>
              <Chip
                size="sm"
                variant="soft"
                color={unreadCount > 0 ? "danger" : "default"}
              >
                {unreadCount > 0 ? `${unreadCount} 条未读` : "全部已读"}
              </Chip>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                size="sm"
                variant="ghost"
                isIconOnly
                isDisabled={notifications.isFetching}
                aria-label="刷新通知"
                onPress={() => {
                  setActionError(null);
                  void notifications.refetch();
                }}
              >
                <RefreshCw
                  aria-hidden="true"
                  className={`size-4 ${notifications.isFetching ? "animate-spin" : ""}`}
                />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                isPending={markAllRead.isPending}
                isDisabled={unreadCount === 0 || markAllRead.isPending}
                onPress={() => {
                  void handleMarkAllRead();
                }}
              >
                <CheckCheck aria-hidden="true" className="size-4" />
                全部已读
              </Button>
            </div>
          </div>

          <div className="border-b border-separator px-4 pb-2.5">
            <Tabs
              selectedKey={filter}
              onSelectionChange={(key) => {
                if (key === "all" || key === "unread") {
                  setFilter(key);
                }
              }}
            >
              <Tabs.ListContainer>
                <Tabs.List aria-label="通知筛选">
                  <Tabs.Tab id="all">
                    全部
                    <Tabs.Indicator />
                  </Tabs.Tab>
                  <Tabs.Tab id="unread">
                    {unreadCount > 0 ? `未读 (${unreadCount})` : "未读"}
                    <Tabs.Indicator />
                  </Tabs.Tab>
                </Tabs.List>
              </Tabs.ListContainer>
            </Tabs>
          </div>

          <div className="flex-1 overflow-y-auto">
            {actionErrorCopy ? (
              <div className="px-4 pt-3">
                <Alert status="danger">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Title>操作未能完成</Alert.Title>
                    <Alert.Description>
                      {actionErrorCopy.message}
                      {actionErrorCopy.requestId
                        ? `（请求编号：${actionErrorCopy.requestId}）`
                        : ""}
                    </Alert.Description>
                  </Alert.Content>
                </Alert>
              </div>
            ) : null}

            {queryErrorCopy && items.length > 0 ? (
              <div className="px-4 pt-3">
                <Alert status="danger">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Title>刷新通知失败</Alert.Title>
                    <Alert.Description>
                      {queryErrorCopy.message}
                      {queryErrorCopy.requestId
                        ? `（请求编号：${queryErrorCopy.requestId}）`
                        : ""}
                    </Alert.Description>
                  </Alert.Content>
                </Alert>
              </div>
            ) : null}

            {notifications.isPending ? (
              <div
                role="status"
                aria-live="polite"
                className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-sm text-muted"
              >
                <Spinner size="md" />
                <span>正在加载通知…</span>
              </div>
            ) : queryErrorCopy && items.length === 0 ? (
              <div className="flex flex-col gap-3 px-4 py-6">
                <Alert status="danger">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Title>通知加载失败</Alert.Title>
                    <Alert.Description>
                      {queryErrorCopy.message}
                      {queryErrorCopy.requestId
                        ? `（请求编号：${queryErrorCopy.requestId}）`
                        : ""}
                    </Alert.Description>
                  </Alert.Content>
                </Alert>
                <div className="flex justify-center">
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={() => {
                      void notifications.refetch();
                    }}
                  >
                    重试
                  </Button>
                </div>
              </div>
            ) : visibleItems.length === 0 ? (
              <EmptyState className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
                <Bell aria-hidden="true" className="size-8 text-muted" />
                <p className="text-sm font-medium text-foreground">
                  {filter === "unread" ? "暂无未读通知" : "暂无通知"}
                </p>
                <p className="text-xs text-muted">
                  {filter === "unread"
                    ? "当前已加载的通知都已阅读。"
                    : "任务完成或异常结果将保存在这里，刷新页面后仍可追溯。"}
                </p>
              </EmptyState>
            ) : (
              <ul aria-label="通知列表" className="divide-y divide-separator">
                {visibleItems.map((item) => (
                  <NotificationRow
                    key={item.id}
                    item={item}
                    isMarkingRead={pendingItemId === item.id}
                    isBulkUpdating={markAllRead.isPending}
                    onMarkRead={(id) => {
                      void handleMarkRead(id);
                    }}
                    onOpenTarget={handleOpenTarget}
                  />
                ))}
              </ul>
            )}
          </div>

          {notifications.hasNextPage ? (
            <div className="border-t border-separator p-3">
              <Button
                fullWidth
                size="sm"
                variant="secondary"
                isPending={notifications.isFetchingNextPage}
                isDisabled={notifications.isFetchingNextPage}
                onPress={() => {
                  void notifications.fetchNextPage();
                }}
              >
                {notifications.isFetchingNextPage
                  ? "正在加载更多…"
                  : "加载更多"}
              </Button>
            </div>
          ) : null}
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}
