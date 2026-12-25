"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LibraryIcon, ProgressIcon, TodayIcon, WorkoutsIcon } from "@/components/icons";
import { activeTab, TABS, type TabDef } from "./chrome";

const ICONS: Record<TabDef["icon"], typeof TodayIcon> = {
  today: TodayIcon, workouts: WorkoutsIcon, progress: ProgressIcon, library: LibraryIcon,
};

/** Compact floating icon-only pill, anchored to the bottom safe area of the fixed app container. */
export default function TabBar() {
  const pathname = usePathname();
  const current = activeTab(pathname);
  return (
    <nav
      aria-label="Primary"
      className="absolute inset-x-0 z-40 mx-auto w-fit max-w-[320px] rounded-full bg-surface px-1 shadow-float"
      style={{ bottom: "calc(var(--safe-bottom) + var(--tabbar-gap))", height: "var(--tabbar-height)" }}
    >
      <ul className="flex h-full items-center">
        {TABS.map((t) => {
          const active = t.href === current;
          const Icon = ICONS[t.icon];
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-label={t.label}
                title={t.label}
                aria-current={active ? "page" : undefined}
                className={`flex h-14 w-16 items-center justify-center ${active ? "text-primary" : "text-muted"}`}
              >
                <span
                  className="tab-pill flex h-9 w-12 items-center justify-center rounded-full"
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
