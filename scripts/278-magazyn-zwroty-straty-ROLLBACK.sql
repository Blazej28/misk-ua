-- ROLLBACK: Magazyn – zwroty, straty i terminy ważności
BEGIN;
DROP INDEX IF EXISTS public.warehouse_moves_expiry_idx;
DROP INDEX IF EXISTS public.warehouse_moves_losses_idx;
ALTER TABLE public.warehouse_moves DROP CONSTRAINT IF EXISTS warehouse_moves_loss_reason_check;
ALTER TABLE public.warehouse_moves DROP COLUMN IF EXISTS expiry_date;
ALTER TABLE public.warehouse_moves DROP COLUMN IF EXISTS loss_reason;
COMMIT;
