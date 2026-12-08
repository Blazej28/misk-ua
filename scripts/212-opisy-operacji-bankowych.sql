-- 212: opisy operacji bankowych dla księgowej.
-- Komentarze (record_comments) także przy operacji z wyciągu (target_type 'bank_tx' = bank_transactions)
-- oraz typ opisu (tag), np. 'refund' = Zwrot, 'wrong_payment', 'private', 'deposit', 'bank_fee', 'question', 'other'.
ALTER TABLE public.record_comments ADD COLUMN IF NOT EXISTS tag text;
ALTER TABLE public.record_comments DROP CONSTRAINT IF EXISTS record_comments_target_type_check;
ALTER TABLE public.record_comments ADD CONSTRAINT record_comments_target_type_check
  CHECK (target_type IN ('ksef', 'sale', 'document', 'bank_tx'));
