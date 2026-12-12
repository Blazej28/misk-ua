-- Wycofanie 261: przywraca stan sprzed migracji
DROP INDEX IF EXISTS public.ksef_imported_invoices_rate_missing_idx;
CREATE INDEX IF NOT EXISTS ai_answers_created_idx ON public.ai_assistant_answers USING btree (created_at DESC);
