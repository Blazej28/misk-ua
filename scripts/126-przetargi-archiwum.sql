-- Przetargi: archiwum ofert przetargowych firmy – wynik (wygrana / przegrana / unieważniony) i nasza cena do statystyk.
-- Tylko nowe kolumny, nic nie jest kasowane. Wycofanie: 126-przetargi-archiwum-ROLLBACK.sql
ALTER TABLE public.public_tender_marks ADD COLUMN IF NOT EXISTS outcome text CHECK (outcome IN ('won', 'lost', 'cancelled'));
ALTER TABLE public.public_tender_marks ADD COLUMN IF NOT EXISTS our_price numeric(14, 2);
