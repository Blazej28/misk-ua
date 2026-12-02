-- 124: Górny pasek – 4 skróty do ulubionych kart („+ Dodaj skrót”). Lista adresów per użytkownik, wspólna dla telefonu i komputera.
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS nav_shortcuts jsonb;
