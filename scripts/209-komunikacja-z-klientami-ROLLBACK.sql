-- ROLLBACK UA 209 (PL 226): komunikacja firm z klientami.
-- Usuwa tylko nowe tabele komunikacji firm z klientami (z ich danymi). Nie dotyka WhatsApp MiSKI (whatsapp_messages) ani innych tabel.
-- Pliki w Storage (invoice-attachments/customer-comm/…) zostają – usuń je ręcznie w Storage, jeśli trzeba.
BEGIN;
DROP TABLE IF EXISTS public.customer_shared_files;
DROP TABLE IF EXISTS public.customer_msg_templates;
DROP TABLE IF EXISTS public.customer_messages;
DROP TABLE IF EXISTS public.customer_contacts;
DROP TABLE IF EXISTS public.customer_comm_channels;
DROP TABLE IF EXISTS public.customer_comm_settings;
COMMIT;
