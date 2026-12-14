-- 277: Magazyn – zwroty do dostawcy, towar uszkodzony i przeterminowany oraz terminy ważności dostaw.
-- warehouse_moves.loss_reason: powód wydania-straty ('return_supplier', 'damaged', 'expired', 'other'); NULL = zwykłe wydanie.
-- warehouse_moves.expiry_date: termin ważności partii przy przyjęciu (dostawie).
-- Dane bez zmian. Można uruchomić wielokrotnie. Wycofanie: 277-magazyn-zwroty-straty-ROLLBACK.sql
BEGIN;

ALTER TABLE public.warehouse_moves ADD COLUMN IF NOT EXISTS loss_reason text;
ALTER TABLE public.warehouse_moves ADD COLUMN IF NOT EXISTS expiry_date date;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'warehouse_moves_loss_reason_check') THEN
    ALTER TABLE public.warehouse_moves ADD CONSTRAINT warehouse_moves_loss_reason_check
      CHECK (loss_reason IS NULL OR (kind = 'out' AND loss_reason IN ('return_supplier', 'damaged', 'expired', 'other')));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS warehouse_moves_losses_idx
  ON public.warehouse_moves (company_id, move_date) WHERE loss_reason IS NOT NULL;
CREATE INDEX IF NOT EXISTS warehouse_moves_expiry_idx
  ON public.warehouse_moves (company_id, expiry_date) WHERE expiry_date IS NOT NULL;

COMMIT;
