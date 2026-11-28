import type { InfiniteData } from "@tanstack/react-query";
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { useMemo } from "react";

import { useAuth } from "@/features/auth/auth-provider";
import { ApiError } from "@/lib/api/errors";

import type { NotificationItem, NotificationPage } from "./api";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "./api";

export const defaultNotificationPageSize = 20;

export const notificationKeys = {
  all: ["notifications"] as const,
  list: (limit: number) => ["notifications", "list", { limit }] as const,
};

function useNotificationCsrf() {
  const token = useAuth().data?.csrf_token;
  return () => {
    if (!token) throw new ApiError("authentication_required", "请重新登录。");
    return token;
  };
}

export function useNotificationList(limit = defaultNotificationPageSize) {
  const query = useInfiniteQuery({
    queryKey: notificationKeys.list(limit),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      listNotifications(
        pageParam ? { limit, cursor: pageParam, signal } : { limit, signal },
      ),
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
    retry: false,
    staleTime: 30_000,
  });

  const items = useMemo(() => {
    const pages = query.data?.pages ?? [];
    const seen = new Set<string>();
    const merged: NotificationItem[] = [];
    for (const page of pages) {
      for (const item of page.items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        merged.push(item);
      }
    }
    return merged;
  }, [query.data]);

  const unreadCount = query.data?.pages[0]?.unread_count ?? 0;

  return {
    ...query,
    items,
    unreadCount,
  };
}

export function useMarkNotificationRead() {
  const csrf = useNotificationCsrf();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => markNotificationRead(csrf(), id),
    onSuccess: (updated) => {
      queryClient.setQueriesData<InfiniteData<NotificationPage>>(
        { queryKey: notificationKeys.all },
        (current) => {
          if (!current) return current;
          let wasUnread = false;
          const pages = current.pages.map((page) => ({
            ...page,
            items: page.items.map((item) => {
              if (item.id !== updated.id) return item;
              if (item.read_at === null && updated.read_at !== null) {
                wasUnread = true;
              }
              return updated;
            }),
          }));
          if (wasUnread && pages[0]) {
            pages[0] = {
              ...pages[0],
              unread_count: Math.max(0, pages[0].unread_count - 1),
            };
          }
          return { ...current, pages };
        },
      );
      void queryClient.invalidateQueries({ queryKey: notificationKeys.all });
    },
  });
}

export function useMarkAllNotificationsRead() {
  const csrf = useNotificationCsrf();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => markAllNotificationsRead(csrf()),
    onSuccess: () => {
      const readAt = new Date().toISOString();
      queryClient.setQueriesData<InfiniteData<NotificationPage>>(
        { queryKey: notificationKeys.all },
        (current) => {
          if (!current) return current;
          return {
            ...current,
            pages: current.pages.map((page) => ({
              ...page,
              unread_count: 0,
              items: page.items.map((item) =>
                item.read_at === null ? { ...item, read_at: readAt } : item,
              ),
            })),
          };
        },
      );
      void queryClient.invalidateQueries({ queryKey: notificationKeys.all });
    },
  });
}
