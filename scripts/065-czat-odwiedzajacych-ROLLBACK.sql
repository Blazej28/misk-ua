-- Wycofanie 065: usuwa czat dla odwiedzających (historię pytań gości i zostawione kontakty)
BEGIN;
DROP TABLE IF EXISTS public.visitor_leads;
DROP TABLE IF EXISTS public.visitor_chat_messages;
COMMIT;
