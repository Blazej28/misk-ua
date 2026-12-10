-- Cofnięcie 230-transfer-plikow-firm.sql (usuwa licznik transferu plików firm)
drop function if exists public.record_file_transfer(text, text, bigint);
drop table if exists public.company_file_transfer;
