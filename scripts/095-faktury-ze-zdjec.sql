-- 095: faktury ze zdjęć (WhatsApp, „Moje dokumenty”) powiązane z fakturami w aplikacji i w KSeF.
-- documents.sales_invoice_id – faktura sprzedaży w aplikacji utworzona ze zdjęcia albo zgodna z nim,
-- documents.ksef_invoice_id  – ta sama faktura pobrana z KSeF (wersja z KSeF jest ważniejsza, zdjęcie zostaje w historii),
-- documents.duplicate_of     – to samo zdjęcie / ta sama faktura wysłana drugi raz,
-- documents.superseded_at    – kiedy dokument zastąpiła faktura z aplikacji / KSeF.
-- whatsapp_pending_invoices.kind – 'protocol' (dotychczas) albo 'photo' (faktura sprzedaży ze zdjęcia; „TAK” dotyczy całej paczki zdjęć).
alter table documents add column if not exists sales_invoice_id uuid references sales_invoices(id) on delete set null;
alter table documents add column if not exists ksef_invoice_id uuid references ksef_imported_invoices(id) on delete set null;
alter table documents add column if not exists duplicate_of uuid references documents(id) on delete set null;
alter table documents add column if not exists superseded_at timestamptz;
create index if not exists documents_photo_invoices_idx on documents (company_id, document_type) where duplicate_of is null and ksef_invoice_id is null;
alter table whatsapp_pending_invoices add column if not exists kind text not null default 'protocol';
