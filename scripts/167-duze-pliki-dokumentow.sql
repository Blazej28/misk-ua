-- 167 (UA): Duże pliki dokumentów (do 50 MB) – magazyn „upload-staging”
--   Przeglądarka wysyła plik ponad 4 MB prosto do tego magazynu (podpisany adres z /api/uploads/prepare),
--   a API dokumentów i polis pobiera go stamtąd, zapisuje tam gdzie dotąd i usuwa z magazynu.
--   Dzięki temu nie obowiązuje limit 4,5 MB treści żądania w funkcjach Vercel.
-- Prywatny magazyn (dostęp tylko przez API z kluczem serwisowym), limit jednego pliku 50 MB.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 167-duze-pliki-dokumentow-ROLLBACK.sql
-- Uwaga: aplikacja sama tworzy ten magazyn, jeśli go nie ma – skrypt ustawia go jawnie i poprawia limit.
BEGIN;

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('upload-staging', 'upload-staging', false, 52428800)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 52428800;

COMMIT;
