-- Wycofanie 062: usuwa kolumny issued_by i created_via (pozostałe dane faktur bez zmian)
ALTER TABLE sales_invoices DROP COLUMN IF EXISTS issued_by;
ALTER TABLE sales_invoices DROP COLUMN IF EXISTS created_via;
