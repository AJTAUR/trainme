import { getDb } from "@/db/client";
import { buildExport } from "@/lib/export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const data = await buildExport(getDb(), new Date());
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="trainme-export-${data.today}.json"`,
      "cache-control": "no-store",
    },
  });
}
