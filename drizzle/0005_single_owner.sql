CREATE UNIQUE INDEX "users_single_owner" ON "users" USING btree ((true));--> statement-breakpoint
-- Defense in depth for Supabase: tables, sequences and functions created later by the app's role
-- (postgres) are no longer granted to the Data API roles by default (RLS still hides rows anyway).
-- No-op where those roles, the postgres role, or membership in it do not exist (Neon, PGlite, plain Postgres).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
    IF pg_has_role(current_user, 'postgres', 'MEMBER') THEN
      ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
      ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
      ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;
    END IF;
  END IF;
END $$;
