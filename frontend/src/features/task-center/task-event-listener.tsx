import { Link, Toast } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { notificationKeys } from "@/features/notifications/queries";
import { strmKeys } from "@/features/strm-management/queries";
import { decodeNotificationEvent } from "@/lib/events/notification-events";
import { decodeTaskEvent } from "@/lib/events/task-events";

import { scheduleKeys, taskKeys } from "./queries";
import { outcomes } from "./task-kinds";

export function TaskEventListener() {
  const client = useQueryClient();
  const [showNotifications, setShowNotifications] = useState(false);
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const stream = new EventSource("/api/v1/events");
    let timer: number | undefined;
    let tasksChanged = false;
    let schedulesChanged = false;
    let notificationsChanged = false;
    const changedTasks = new Set<string>();

    function refresh() {
      timer = undefined;
      if (tasksChanged) {
        void client.invalidateQueries({ queryKey: taskKeys.lists });
        void client.invalidateQueries({ queryKey: strmKeys.all });
      }
      if (schedulesChanged)
        void client.invalidateQueries({ queryKey: scheduleKeys.all });
      if (notificationsChanged) {
        void client.invalidateQueries({ queryKey: notificationKeys.all });
      }
      for (const id of changedTasks) {
        void client.invalidateQueries({ queryKey: taskKeys.detail(id) });
      }
      tasksChanged = false;
      schedulesChanged = false;
      notificationsChanged = false;
      changedTasks.clear();
    }
    function delayRefresh() {
      timer ??= window.setTimeout(refresh, 250);
    }
    function onOpen() {
      void client.invalidateQueries({ queryKey: taskKeys.all });
      void client.invalidateQueries({ queryKey: scheduleKeys.all });
      void client.invalidateQueries({ queryKey: strmKeys.all });
      void client.invalidateQueries({ queryKey: notificationKeys.all });
    }
    function onTaskChange(event: Event) {
      const info = decodeTaskEvent(event);
      if (!info) return;
      changedTasks.add(info.id);
      tasksChanged = true;
      delayRefresh();
      if (info.notification) {
        setShowNotifications(true);
        Toast.toast(outcomes[info.notification], {
          variant:
            info.notification === "success"
              ? "success"
              : info.notification === "failure"
                ? "danger"
                : "warning",
          description: (
            <Link href={`/tasks/${encodeURIComponent(info.id)}`}>查看任务</Link>
          ),
          timeout: 7000,
        });
      }
    }
    function onScheduleChange(event: Event) {
      if (!decodeTaskEvent(event)) return;
      schedulesChanged = true;
      delayRefresh();
    }
    function onNotificationCreated(event: Event) {
      if (!decodeNotificationEvent(event, "created")) return;
      notificationsChanged = true;
      delayRefresh();
    }
    function onNotificationUpdated(event: Event) {
      if (!decodeNotificationEvent(event, "updated")) return;
      notificationsChanged = true;
      delayRefresh();
    }
    stream.addEventListener("open", onOpen);
    stream.addEventListener("task.changed", onTaskChange);
    stream.addEventListener("schedule.changed", onScheduleChange);
    stream.addEventListener("notification.created", onNotificationCreated);
    stream.addEventListener("notification.updated", onNotificationUpdated);
    return () => {
      stream.close();
      if (timer !== undefined) window.clearTimeout(timer);
      Toast.toast.clear();
    };
  }, [client]);

  return showNotifications ? <Toast.Provider placement="bottom end" /> : null;
}
