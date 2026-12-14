-- ROLLBACK 269: private_marked_by z powrotem jako uuid (wartości nie będące uuid zostają wyczyszczone).
ALTER TABLE public.ksef_imported_invoices
  ALTER COLUMN private_marked_by TYPE uuid
  USING (CASE WHEN private_marked_by ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN private_marked_by::uuid END);
