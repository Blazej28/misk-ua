-- Cofnięcie 086. Najpierw przywróć status „do zapłaty” fakturom oznaczonym automatem
-- (te same kroki co w /mnt/project-files/gotowka-karta/087-oznaczenie-ROLLBACK.sql), potem usuń kolumny.
alter table ksef_imported_invoices drop column if exists payment_method, drop column if exists refund_status;
alter table documents drop column if exists payment_method, drop column if exists paid_at, drop column if exists refund_status;
