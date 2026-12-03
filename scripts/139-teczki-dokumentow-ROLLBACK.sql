-- Wycofanie 139: dokumenty zostają, znikają tylko przypisania do teczek i umów oraz własne teczki.
ALTER TABLE public.documents DROP COLUMN IF EXISTS company_contract_id;
ALTER TABLE public.documents DROP COLUMN IF EXISTS folder_key;
DROP TABLE IF EXISTS public.company_doc_folders;
