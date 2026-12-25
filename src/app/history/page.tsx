import { redirect } from "next/navigation";

// History became the Progress tab; keep old links and the Home Screen shortcut working.
export default function Page() {
  redirect("/progress");
}
