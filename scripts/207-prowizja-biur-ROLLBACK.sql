-- ROLLBACK UA 207 (PL 224): usuwa tabele prowizji biur i ustawienie. Wystawione faktury prowizyjne MiSK zostają w sales_invoices.
DROP TABLE IF EXISTS public.office_commissions;
DROP TABLE IF EXISTS public.office_commission_offices;
DELETE FROM public.system_settings WHERE key = 'office_commission';
