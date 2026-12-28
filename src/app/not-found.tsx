import { NotFoundState } from "@/components/not-found-state";
import "./globals.css";

export default function RootNotFound() {
  return (
    <html lang="ar" dir="rtl">
      <body className="flex min-h-dvh flex-col bg-slate-50">
        <NotFoundState />
      </body>
    </html>
  );
}
