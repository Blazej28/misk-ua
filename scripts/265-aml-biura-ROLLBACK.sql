-- Cofnięcie 265-aml-biura.sql (usuwa wszystkie dane AML – przed uruchomieniem zrób kopię, dane trzeba trzymać 5 lat)
DROP TABLE IF EXISTS public.aml_events;
DROP TABLE IF EXISTS public.aml_trainings;
DROP TABLE IF EXISTS public.aml_office_settings;
DROP TABLE IF EXISTS public.aml_reports;
DROP TABLE IF EXISTS public.aml_tx_reviews;
DROP TABLE IF EXISTS public.aml_persons;
DROP TABLE IF EXISTS public.aml_client_cards;
