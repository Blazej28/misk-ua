-- ROLLBACK 222: видаляє дату «Рахуємо від» (зарахування рахунків лишаються в purchase_invoice_payments)
begin;
alter table public.supplier_prepaid_accounts drop column if exists start_date;
commit;
