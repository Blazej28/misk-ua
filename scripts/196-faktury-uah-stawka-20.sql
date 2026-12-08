-- MiSK Україна: domyślna stawka ПДВ 20% (zamiast polskich 23%) w pozycjach rachunków i cenniku.
-- Waluty w bazie misk-ua mają już domyślnie 'UAH'. Istniejących wierszy nie zmieniamy.
alter table public.sales_invoice_items alter column vat_rate set default '20';
alter table public.invoice_products alter column vat_rate set default '20';
