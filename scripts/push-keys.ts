import { generateVAPIDKeys } from "web-push";

// Prints a fresh VAPID key pair for .env.local / Vercel env. Writes no files.
const { publicKey, privateKey } = generateVAPIDKeys();
console.log(`NEXT_PUBLIC_VAPID_PUBLIC_KEY=${publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${privateKey}`);
