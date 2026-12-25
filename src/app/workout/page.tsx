import { redirect } from "next/navigation";

type Props = { searchParams: Promise<{ start?: string | string[] }> };

/** The old runner's address: still opens (old links, notifications, the installed app's start page) and goes to the player. */
export default async function Page({ searchParams }: Props) {
  const { start } = await searchParams;
  const id = Array.isArray(start) ? start[0] : start;
  redirect(id ? `/play?start=${encodeURIComponent(id)}` : "/play");
}
