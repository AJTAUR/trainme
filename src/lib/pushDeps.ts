import { Client, Receiver } from "@upstash/qstash";
import { sendNotification } from "web-push";
import { getDb } from "@/db/client";
import type { PushDeps } from "./push";

/**
 * Real push dependencies built from env vars, or null when push is not
 * configured (routes then answer 503 and the client ignores it).
 */
export function getPushDeps(env: NodeJS.ProcessEnv = process.env): PushDeps | null {
  const {
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv, VAPID_SUBJECT: subject,
    QSTASH_TOKEN: token, QSTASH_CURRENT_SIGNING_KEY: current, QSTASH_NEXT_SIGNING_KEY: next, APP_BASE_URL: base,
  } = env;
  if (!pub || !priv || !subject || !token || !current || !next || !base) return null;
  const baseUrl = base.replace(/\/+$/, "");
  const client = new Client({ token });
  const receiver = new Receiver({ currentSigningKey: current, nextSigningKey: next });
  const vapid = { subject, publicKey: pub, privateKey: priv };

  return {
    db: getDb(),
    baseUrl,
    now: () => Date.now(),
    scheduler: {
      async publish({ url, body, notBefore }) {
        const res = await client.publishJSON({ url, body: JSON.parse(body), notBefore });
        return { messageId: res.messageId };
      },
      async cancel(messageId) { await client.messages.cancel(messageId); },
    },
    verifier: { verify: (req) => receiver.verify(req) },
    sender: {
      async send(sub, payload) {
        try {
          const res = await sendNotification(sub, JSON.stringify(payload), { vapidDetails: vapid, TTL: 120, urgency: "high" });
          return { statusCode: res.statusCode };
        } catch (e) {
          const statusCode = (e as { statusCode?: number }).statusCode;
          if (typeof statusCode === "number") return { statusCode };
          throw new Error("push send failed"); // never include endpoint/keys
        }
      },
    },
  };
}
