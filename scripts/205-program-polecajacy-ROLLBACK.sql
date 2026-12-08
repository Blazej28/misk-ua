-- ROLLBACK 205 (UA): usuwa program polecający (linki, polecenia, naliczone prowizje, odliczenia).
-- Faktury MiSK zostają bez zmian (pozycje „Rabat/Prowizja z programu polecającego” na wystawionych fakturach nie znikają).
DROP TABLE IF EXISTS public.referral_invoice_lines;
DROP TABLE IF EXISTS public.referral_commissions;
DROP TABLE IF EXISTS public.referrals;
DROP TABLE IF EXISTS public.referral_codes;
DELETE FROM public.system_settings WHERE key = 'referral_program';
