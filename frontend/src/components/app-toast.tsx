import { Toast } from "@heroui/react";
import type { ReactNode } from "react";

export type AppToastVariant =
  "default" | "accent" | "success" | "warning" | "danger";

export type AppToastOptions = {
  title: string;
  description?: ReactNode;
  variant?: AppToastVariant;
  timeout?: number;
};

export function showToast({
  title,
  description,
  variant = "default",
  timeout = 4500,
}: AppToastOptions) {
  return Toast.toast(title, {
    variant,
    timeout,
    ...(description !== undefined ? { description } : {}),
  });
}

export function clearToasts() {
  Toast.toast.clear();
}

export function AppToastProvider() {
  return <Toast.Provider placement="top end" />;
}
