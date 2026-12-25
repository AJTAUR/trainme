"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LibraryIcon, ProgressIcon, TodayIcon, WorkoutsIcon } from "@/components/icons";
import { activeTab, TABS, type TabDef } from "./chrome";

const ICONS: Record<TabDef["icon"], typeof TodayIcon> = {
  today: TodayIcon, workouts: WorkoutsIcon, progress: ProgressIcon, library: LibraryIcon,
};

/** Icon-only bar docked to the very bottom edge; its background extends through the home-indicator safe area. */
export default function TabBar() {
  const pathname = usePathname();
  const current = activeTab(pathname);
  return (
    <nav
      aria-label="Primary"
      className="absolute inset-x-0 bottom-0 z-40 bg-surface"
      style={{ paddingBottom: "var(--safe-bottom)", boxShadow: "0 -1px 0 var(--line)" }}
    >
      <ul className="mx-auto grid max-w-[420px] grid-cols-4" style={{ height: "var(--tabbar-height)" }}>
        {TABS.map((t) => {
          const active = t.href === current;
          const Icon = ICONS[t.icon];
          return (
            <li key={t.href} className="flex">
              <Link
                href={t.href}
                aria-label={t.label}
                title={t.label}
                aria-current={active ? "page" : undefined}
                className={`flex h-full w-full items-center justify-center ${active ? "text-primary" : "text-muted"}`}
              >
                <span
                  className="tab-pill flex h-10 w-14 items-center justify-center rounded-full"
                  data-active={active ? "true" : undefined}
                >
                  <Icon size={28} weight={active ? "fill" : "regular"} />
                </span>
                <span className="sr-only">{t.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
