-- Wycofanie 264 (UA): usuwa dziennik budowy (wpisy z panelu/WhatsAppa), przypięcia kosztów do pozycji budżetu
-- i stan ostrzeżeń budżetu. Faktury, koszty, budżety i pliki zostają bez zmian.
DROP TABLE IF EXISTS public.project_budget_assignments;
DROP TABLE IF EXISTS public.project_diary_entries;
DROP TABLE IF EXISTS public.project_budget_alerts;
