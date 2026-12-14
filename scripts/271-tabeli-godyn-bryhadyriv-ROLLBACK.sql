-- Wycofanie 271 (UA, port PL 307): usuwa listy godzin brygadzistów (grupy, listy, historia). Godziny już przyjęte do
-- attendance_months zostają (to zwykłe wiersze List obecności).
BEGIN;
DROP TABLE IF EXISTS public.hr_timesheet_events;
DROP TABLE IF EXISTS public.hr_timesheets;
DROP TABLE IF EXISTS public.hr_work_groups;
COMMIT;
