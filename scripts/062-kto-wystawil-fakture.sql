-- 062: kto wystawił fakturę sprzedaży i skąd się wziął szkic.
-- issued_by   – id użytkownika, który kliknął „Wystaw” (albo 'recurring' dla faktur cyklicznych)
-- created_via – kanał utworzenia: app, protocol, whatsapp, recurring, proforma
-- Wycofanie: 062-kto-wystawil-fakture-ROLLBACK.sql
ALTER TABLE sales_invoices ADD COLUMN IF NOT EXISTS issued_by text;
ALTER TABLE sales_invoices ADD COLUMN IF NOT EXISTS created_via text;

-- Uzupełnienie kanału dla istniejących faktur (issued_by dla starych faktur nie jest znane)
UPDATE sales_invoices s SET created_via = CASE
    WHEN s.source_protocol IS NOT NULL AND EXISTS (SELECT 1 FROM whatsapp_pending_invoices w WHERE w.invoice_id = s.id) THEN 'whatsapp'
    WHEN s.source_protocol IS NOT NULL THEN 'protocol'
    WHEN s.recurring_id IS NOT NULL THEN 'recurring'
    WHEN s.proforma_id IS NOT NULL THEN 'proforma'
    ELSE 'app'
  END
WHERE s.created_via IS NULL;
