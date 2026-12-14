-- ROLLBACK 275: відрядження – квитки і готелі (прибирає прикріплення; документи й відрядження лишаються)
BEGIN;
DROP TABLE IF EXISTS public.business_trip_items;
ALTER TABLE public.business_trips DROP COLUMN IF EXISTS worker_id;
COMMIT;
