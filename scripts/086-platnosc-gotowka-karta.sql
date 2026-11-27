-- 086: sposób zapłaty z faktury/paragonu (gotówka, karta, BLIK) i oznaczenie „do zwrotu”
-- (karta bez pokrycia na wyciągu firmy → prawdopodobnie prywatne środki, do zwrotu płacącemu).
-- Uruchomione przez Claude 2026-11-27.
alter table ksef_imported_invoices add column if not exists payment_method text, add column if not exists refund_status text;
alter table documents add column if not exists payment_method text, add column if not exists paid_at date, add column if not exists refund_status text;
-- payment_method: cash | card | mobile | user (ręcznie „do zapłaty” – automat już nie oznacza)
-- refund_status: to_refund | no_statement (brak wyciągu za ten dzień) | refunded
