-- ROLLBACK 212: usuwa opisy operacji bankowych i kolumnę typu opisu.
DELETE FROM public.record_comments WHERE target_type = 'bank_tx';
ALTER TABLE public.record_comments DROP CONSTRAINT IF EXISTS record_comments_target_type_check;
ALTER TABLE public.record_comments ADD CONSTRAINT record_comments_target_type_check
  CHECK (target_type IN ('ksef', 'sale', 'document'));
ALTER TABLE public.record_comments DROP COLUMN IF EXISTS tag;
