-- 269: poprawka do 267 (prywatny zakup): private_marked_by jako text, bo id użytkowników to tekst (np. „user-11”),
-- a nie uuid – oznaczenie „Prywatny zakup – do zwrotu firmie” kończyło się błędem „Nieprawidłowy format danych”.
-- Idempotentne.
ALTER TABLE public.ksef_imported_invoices
  ALTER COLUMN private_marked_by TYPE text USING private_marked_by::text;
