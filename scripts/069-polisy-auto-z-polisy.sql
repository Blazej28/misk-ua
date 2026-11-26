-- 069: polisy ↔ auta — auto wynika z polisy (VIN albo numer rejestracyjny w „Dotyczy”).
-- Jednorazowa poprawka istniejących polis. Kopia poprzednich przypisań: insurance_policies_vehicle_backup_069
-- (cofnięcie: 069-polisy-auto-z-polisy-ROLLBACK.sql). Skrypt można uruchomić ponownie — kopia trzyma pierwszy stan.

CREATE TABLE IF NOT EXISTS public.insurance_policies_vehicle_backup_069 (
  policy_id uuid PRIMARY KEY,
  old_vehicle_id uuid,
  new_vehicle_id uuid,
  changed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.insurance_policies_vehicle_backup_069 ENABLE ROW LEVEL SECURITY;

WITH pol AS (
  SELECT p.id, p.company_id, p.vehicle_id,
         upper(regexp_replace(coalesce(p.insured_object, ''), '[^A-Za-z0-9]', '', 'g')) AS hay,
         upper(coalesce(p.insured_object, '')) ~ '(^|[^A-Z0-9])[A-HJ-NPR-Z0-9]{17}([^A-Z0-9]|$)' AS has_vin
  FROM public.insurance_policies p
  WHERE coalesce(p.insured_object, '') <> ''
),
veh AS (
  SELECT v.id, v.company_id, v.archived_at,
         upper(regexp_replace(coalesce(v.vin, ''), '[^A-Za-z0-9]', '', 'g')) AS vin,
         upper(regexp_replace(v.registration, '[^A-Za-z0-9]', '', 'g')) AS reg
  FROM public.vehicles v
),
hits AS (
  -- 1 = po VIN, 2 = po numerze rejestracyjnym (auto z innym VIN-em niż na polisie odpada)
  SELECT pol.id AS policy_id, veh.id AS vehicle_id, veh.archived_at,
         CASE WHEN length(veh.vin) = 17 AND position(veh.vin IN pol.hay) > 0 THEN 1 ELSE 2 END AS rank
  FROM pol
  JOIN veh ON veh.company_id = pol.company_id
  WHERE (length(veh.vin) = 17 AND position(veh.vin IN pol.hay) > 0)
     OR (length(veh.reg) >= 4 AND position(veh.reg IN pol.hay) > 0
         AND NOT (pol.has_vin AND length(veh.vin) = 17 AND position(veh.vin IN pol.hay) = 0))
),
best AS (
  -- najlepszy rodzaj dopasowania, aktywne auta przed zarchiwizowanymi
  SELECT h.*, min(rank) OVER (PARTITION BY policy_id) AS best_rank,
         bool_or(archived_at IS NULL) OVER (PARTITION BY policy_id, rank) AS any_active
  FROM hits h
),
pick AS (
  SELECT policy_id, min(vehicle_id::text)::uuid AS vehicle_id
  FROM best
  WHERE rank = best_rank AND (archived_at IS NULL OR NOT any_active)
  GROUP BY policy_id
  HAVING count(*) = 1 -- kilka pasujących aut → zostaje do wyboru w aplikacji
),
changed AS (
  SELECT p.id, p.vehicle_id AS old_vehicle_id, pick.vehicle_id AS new_vehicle_id
  FROM public.insurance_policies p
  JOIN pick ON pick.policy_id = p.id
  WHERE p.vehicle_id IS DISTINCT FROM pick.vehicle_id
),
saved AS (
  INSERT INTO public.insurance_policies_vehicle_backup_069 (policy_id, old_vehicle_id, new_vehicle_id)
  SELECT id, old_vehicle_id, new_vehicle_id FROM changed
  ON CONFLICT (policy_id) DO UPDATE SET new_vehicle_id = EXCLUDED.new_vehicle_id
  RETURNING policy_id
)
UPDATE public.insurance_policies p
SET vehicle_id = c.new_vehicle_id, updated_at = now()
FROM changed c
WHERE p.id = c.id;

-- Podgląd: co zmieniono
SELECT p.policy_number, p.insured_object, vo.registration AS bylo, vn.registration AS jest
FROM public.insurance_policies_vehicle_backup_069 b
JOIN public.insurance_policies p ON p.id = b.policy_id
LEFT JOIN public.vehicles vo ON vo.id = b.old_vehicle_id
LEFT JOIN public.vehicles vn ON vn.id = b.new_vehicle_id
ORDER BY p.policy_number;
