"use client";

import type { ReactNode } from "react";

export default function ConfirmForm({
  action,
  method,
  message,
  children,
}: {
  action: string;
  method: "POST" | "GET";
  message: string;
  children: ReactNode;
}) {
  return (
    <form
      action={action}
      method={method}
      onSubmit={(e) => {
        if (!window.confirm(message)) {
          e.preventDefault();
        }
      }}
    >
      {children}
    </form>
  );
}
