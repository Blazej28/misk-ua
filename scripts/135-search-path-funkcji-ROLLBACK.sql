-- Cofnięcie 135: przywraca domyślny (zmienny) search_path funkcji.
ALTER FUNCTION public.update_updated_at_column() RESET search_path;
ALTER FUNCTION public.update_system_settings_updated_at() RESET search_path;
ALTER FUNCTION public.increment_referral_uses(uuid) RESET search_path;
