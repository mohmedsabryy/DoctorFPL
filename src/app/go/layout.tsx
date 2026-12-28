import type { ReactNode } from "react";
import "../globals.css";

export default function GoLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body className="flex min-h-dvh flex-col bg-slate-50">{children}</body>
    </html>
  );
}
