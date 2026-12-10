-- Wycofanie 242: usuwa ręczne ustawienia dostępu do maili z adresu MiSK (wszyscy wracają do dostępu wg roli).
DROP TABLE IF EXISTS public.mail_misk_inbox_access;
