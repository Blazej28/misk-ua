-- Cofnięcie 087 (2026-11-27): faktury z KSeF oznaczone jako zapłacone gotówką / kartą / BLIK-iem
-- wracają do stanu sprzed zmiany (kopia w _kopia_087_gotowka_karta). Nic nie jest usuwane poza
-- jednym powiązaniem wyciągu dodanym przez 087 (V TASK, FVA/941/2026/10, 246 zł).
update ksef_imported_invoices i set payment_status=k.payment_status, paid_amount=k.paid_amount, paid_at=k.paid_at,
  payment_method=k.payment_method, refund_status=k.refund_status, updated_at=now()
from _kopia_087_gotowka_karta k where k.id=i.id;
delete from purchase_invoice_payments where bank_transaction_id='9fbe7698-2171-49ed-9a02-573f87edfce5' and note like '%(auto 087)';
update bank_transactions set matched_amount=0, status='new' where id='9fbe7698-2171-49ed-9a02-573f87edfce5';
