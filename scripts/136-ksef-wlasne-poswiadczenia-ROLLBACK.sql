-- Cofnięcie 136: usuwa sejf poświadczeń KSeF (tokeny firm i certyfikaty księgowych przepadają, aplikacja wraca do certyfikatu platformy).
DROP TABLE IF EXISTS public.ksef_credentials;
