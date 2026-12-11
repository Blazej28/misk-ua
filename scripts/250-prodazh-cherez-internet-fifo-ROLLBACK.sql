-- Відкат 250: видаляє продаж через інтернет і видачі зі складу за рахунками продажу.
-- Оплати рахунків з LiqPay / WayForPay / PayPal залишаються (як «ручні»), статуси оплати не змінюються.
-- Рахунки, виставлені із замовлень, залишаються в Рахунках (це звичайні рахунки продажу).
BEGIN;
DELETE FROM public.warehouse_moves WHERE sale_ref IS NOT NULL;
DROP INDEX IF EXISTS public.uq_warehouse_moves_sale_line;
ALTER TABLE public.warehouse_moves DROP COLUMN IF EXISTS shop_order_id;
ALTER TABLE public.warehouse_moves DROP COLUMN IF EXISTS sale_ref;
DROP TABLE IF EXISTS public.warehouse_sale_scans;
DROP TABLE IF EXISTS public.shop_settlement_ops;
DROP TABLE IF EXISTS public.shop_orders;
DROP TABLE IF EXISTS public.shop_connections;
UPDATE public.sales_invoice_payments SET source = 'manual' WHERE source IN ('paypal', 'liqpay', 'wayforpay', 'prom', 'rozetka');
ALTER TABLE public.sales_invoice_payments DROP CONSTRAINT IF EXISTS sales_invoice_payments_source_check;
ALTER TABLE public.sales_invoice_payments ADD CONSTRAINT sales_invoice_payments_source_check
  CHECK (source IN ('manual', 'bank_file', 'bank_api', 'import', 'payu'));
COMMIT;
