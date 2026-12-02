-- 135: stały search_path dla funkcji (Supabase Security Advisor: function_search_path_mutable, audyt P2-12).
-- Bez zmiany działania: funkcje odwołują się tylko do tabel w public i do now()/timezone().
ALTER FUNCTION public.update_updated_at_column() SET search_path = public, pg_temp;
ALTER FUNCTION public.update_system_settings_updated_at() SET search_path = public, pg_temp;
ALTER FUNCTION public.increment_referral_uses(uuid) SET search_path = public, pg_temp;
