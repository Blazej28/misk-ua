-- ROLLBACK 266: zdejmuje blokadę numeru, przywraca numery kontom demo z kopii i usuwa tabelę próśb.
-- Uwaga: najpierw cofnij kod (lib/whatsapp/phone-claims.ts korzysta z phone_claims).
DROP TRIGGER IF EXISTS misk_users_phone_guard ON public.users;
DROP FUNCTION IF EXISTS public.misk_users_phone_guard();
UPDATE public.users u SET phone = b.phone, updated_at = now()
  FROM public.phone_demo_backup_266 b
 WHERE b.user_id = u.id AND u.phone IS NULL;
DROP TABLE IF EXISTS public.phone_demo_backup_266;
DROP TABLE IF EXISTS public.phone_claims;
DROP FUNCTION IF EXISTS public.misk_phone_key(text);
