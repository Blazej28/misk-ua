-- Funkcje, które klient demo chce mieć, a których program jeszcze nie ma („napiszemy dla Ciebie”).
-- Pokazywane w menu firmy demo jako podświetlone pozycje.
alter table public.companies add column if not exists demo_wishlist jsonb;
