-- Wycofanie 021. UWAGA: usuwa wiadomości, informacje o podpisach i licznik SI MSK RAZEM Z DANYMI.
-- Same pliki w Vercel Blob (messages/...) zostają; po wycofaniu nikt nie ma do nich dostępu przez aplikację.
-- Sprawdzenie przed wycofaniem:
--   SELECT 'messages', count(*) FROM public.messages UNION ALL SELECT 'message_signatures', count(*) FROM public.message_signatures;
BEGIN;
DROP TABLE IF EXISTS public.ai_assistant_usage;
DROP TABLE IF EXISTS public.message_signatures;
DROP TABLE IF EXISTS public.message_attachments;
DROP TABLE IF EXISTS public.messages;
DROP TABLE IF EXISTS public.message_thread_members;
DROP TABLE IF EXISTS public.message_threads;
COMMIT;
