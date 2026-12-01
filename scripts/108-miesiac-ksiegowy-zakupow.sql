-- 108: Reguła miesiąca księgowego dla faktur zakupowych z KSeF (KPiR i rejestr VAT liczą zakupy po booking_date).
-- NULL / 'issue' = wg daty wystawienia (jak dotąd), 'receipt' = wg daty otrzymania w KSeF.
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS purchase_month_rule text
  CHECK (purchase_month_rule IS NULL OR purchase_month_rule IN ('issue', 'receipt'));
