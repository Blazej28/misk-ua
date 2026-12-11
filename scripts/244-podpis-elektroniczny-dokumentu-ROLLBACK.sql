-- Wycofanie 244: usuwa informację o podpisie elektronicznym dokumentów (pliki w magazynie zostają; dokumenty z PDF
-- podpisanym jako głównym plikiem zachowują ten plik).
ALTER TABLE public.documents DROP COLUMN IF EXISTS e_signature;
ALTER TABLE public.documents DROP COLUMN IF EXISTS e_signed_at;
ALTER TABLE public.documents DROP COLUMN IF EXISTS e_signed_by;
ALTER TABLE public.documents DROP COLUMN IF EXISTS e_signed_count;
ALTER TABLE public.documents DROP COLUMN IF EXISTS e_signed_file_path;
ALTER TABLE public.documents DROP COLUMN IF EXISTS e_signed_file_url;
ALTER TABLE public.documents DROP COLUMN IF EXISTS e_signed_file_name;
ALTER TABLE public.documents DROP COLUMN IF EXISTS e_signed_mime;
ALTER TABLE public.documents DROP COLUMN IF EXISTS unsigned_file_path;
ALTER TABLE public.documents DROP COLUMN IF EXISTS unsigned_file_url;
