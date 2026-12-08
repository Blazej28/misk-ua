-- 198 ROLLBACK: usuwa historię przypomnień o brakujących podpisanych umowach.
-- Przypomnienia dalej działają (znacznik w attendance_workers), ale bez historii i karty „Historia przypomnień”.
DROP TABLE IF EXISTS public.hr_contract_sign_reminders;
