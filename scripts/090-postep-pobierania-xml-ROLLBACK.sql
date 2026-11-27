-- Cofnięcie 090: usuwa historię przebiegów pobierania XML i kolumny błędów pobierania.
-- Pobrana treść faktur (xml_content) zostaje.
alter table public.ksef_imported_invoices drop column if exists xml_attempts;
alter table public.ksef_imported_invoices drop column if exists xml_error_at;
alter table public.ksef_imported_invoices drop column if exists xml_error;
drop table if exists public.ksef_xml_runs;
