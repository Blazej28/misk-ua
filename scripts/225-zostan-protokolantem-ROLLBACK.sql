-- ROLLBACK UA 225: „Zostań protokolantem firmy”.
-- Protokolanci już dodani przez przyjęte prośby zostają (zwykłe wiersze protocol_writers); znika tylko lista próśb.
DROP TABLE IF EXISTS public.protocol_writer_offers;
