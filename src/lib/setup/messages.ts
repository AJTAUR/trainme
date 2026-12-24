// Fixed texts shared by the setup handlers and the setup page (no secrets, no imports: client-safe).
export const DB_NOT_CONFIGURED =
  "The database is not configured. In Vercel set DATABASE_URL to the Supabase Transaction pooler address with your database password in it, without the [ ] brackets. The password must be strong (16 or more characters) and use letters and numbers only (a raw #, /, ? or stray % breaks the address). Then redeploy and open this page again.";
export const SIGN_IN_NOT_CONFIGURED =
  "Sign-in is not configured. Remove SESSION_SECRET in Vercel, or use a stronger database password (16+ letters and numbers), then redeploy.";
