-- Cofnięcie 095 (dane w dokumentach i fakturach zostają, znikają tylko powiązania i oznaczenia dubli)
drop index if exists documents_photo_invoices_idx;
alter table documents drop column if exists sales_invoice_id;
alter table documents drop column if exists ksef_invoice_id;
alter table documents drop column if exists duplicate_of;
alter table documents drop column if exists superseded_at;
alter table whatsapp_pending_invoices drop column if exists kind;
