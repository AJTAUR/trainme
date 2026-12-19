"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export const TABS = [
  { href: "/", label: "Home" },
  { href: "/workout", label: "Workout" },
  { href: "/library", label: "Library" },
  { href: "/history", label: "History" },
  { href: "/settings", label: "Settings" },
] as const;

export default function TabBar() {
  const pathname = usePathname();
  // Signed out (login, one-time setup): the tabs would only bounce back to /login.
  if (pathname === "/login" || pathname === "/setup") return null;
  return (
    <nav
      aria-label="Primary"
      className="fixed bottom-0 left-1/2 z-50 w-full max-w-md -translate-x-1/2 border-t border-slate-700 bg-slate-900 pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="flex">
        {TABS.map((t) => {
          const active =
            t.href === "/" ? pathname === "/" : pathname.startsWith(t.href);
          return (
            <li key={t.href} className="flex-1">
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-12 min-w-11 items-center justify-center px-1 text-xs font-medium ${
                  active ? "text-white" : "text-slate-400"
                }`}
              >
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
