-- Cofnięcie 069: przywraca przypisania aut do polis sprzed poprawki i usuwa kopię.
UPDATE public.insurance_policies p
SET vehicle_id = b.old_vehicle_id, updated_at = now()
FROM public.insurance_policies_vehicle_backup_069 b
WHERE p.id = b.policy_id
  AND (b.old_vehicle_id IS NULL OR EXISTS (SELECT 1 FROM public.vehicles v WHERE v.id = b.old_vehicle_id));

DROP TABLE IF EXISTS public.insurance_policies_vehicle_backup_069;
