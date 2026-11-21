-- Raport (tylko odczyt): operacje, które pojawiły się w więcej niż jednym imporcie częściej niż w pojedynczym pliku.
-- „nadmiar” = ile wierszy jest za dużo (łącznie minus największa liczba w jednym imporcie). Nic nie usuwa.
WITH per AS (
  SELECT t.company_id, coalesce(i.account_number, t.bank_account_id::text, '-') AS rachunek, t.booking_date, t.amount, t.currency, t.import_id,
         count(*) AS c, count(*) FILTER (WHERE t.status = 'matched' OR t.matched_amount > 0) AS rozliczone
  FROM public.bank_transactions t LEFT JOIN public.bank_imports i ON i.id = t.import_id
  GROUP BY 1, 2, 3, 4, 5, 6
)
SELECT company_id, rachunek, booking_date, amount, currency, sum(c) AS wierszy, max(c) AS max_w_jednym_pliku,
       sum(c) - max(c) AS nadmiar, count(*) AS importow, sum(rozliczone) AS rozliczonych
FROM per
GROUP BY 1, 2, 3, 4, 5
HAVING sum(c) > max(c)
ORDER BY company_id, booking_date;
