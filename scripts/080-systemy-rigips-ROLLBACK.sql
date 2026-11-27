-- Wycofanie 080: usuwa zestawy Rigips dodane w 080 i materiały dodane w 080, których nie używa żaden inny zestaw.
-- Pozycje cennika z przypisanym takim zestawem tracą przypisanie (kit_id = NULL), ceny pozycji zostają.
BEGIN;
DELETE FROM public.costing_kits WHERE name IN (
  'Ściana działowa Rigips 3.40.04: CW 50, 2 × 12,5 mm obustronnie, wełna 50 mm',
  'Ściana działowa Rigips 3.40.05: CW 75, 2 × 12,5 mm obustronnie, wełna 50 mm',
  'Ściana działowa Rigips 3.40.06: CW 100, 2 × 12,5 mm obustronnie, wełna 50 mm',
  'Ściana działowa Rigips 3.40.02 H2: CW 75, 1 × 12,5 mm GKBI obustronnie (łazienki)',
  'Ściana działowa Rigips 3.40.02 F: CW 75, 1 × 12,5 mm GKF obustronnie (EI 30)',
  'Ściana działowa Rigips 3.40.05 H2: CW 75, 2 × 12,5 mm GKBI obustronnie (łazienki)',
  'Ściana działowa Rigips 3.40.05 F: CW 75, 2 × 12,5 mm GKF obustronnie',
  'Ściana działowa Rigips 3.39.012: podwójny ruszt CW 75, płyta PRO + Rigidur H',
  'Sufit podwieszany Rigips 4.05.25: ruszt jednopoziomowy CD 60, 1 × 12,5 mm',
  'Sufit podwieszany Rigips 4.05.25: ruszt jednopoziomowy CD 60, 2 × 12,5 mm',
  'Sufit podwieszany Rigips 4.05.25 H2: ruszt jednopoziomowy CD 60, 1 × 12,5 mm GKBI (łazienki)',
  'Sufit podwieszany Rigips 4.05.24: ruszt dwupoziomowy CD 60, 1 × 12,5 mm',
  'Sufit podwieszany Rigips 4.05.24: ruszt dwupoziomowy CD 60, 2 × 12,5 mm',
  'Okładzina ściany Rigips 3.21.10: CD 60 na uchwytach, 1 × 12,5 mm',
  'Okładzina ściany Rigips 3.21.10: CD 60 na uchwytach, 2 × 12,5 mm',
  'Okładzina ściany Rigips 3.21.10 H2: CD 60 na uchwytach, 1 × 12,5 mm GKBI (łazienki)',
  'Okładzina ściany Rigips 3.21.10 F: CD 60 na uchwytach, 2 × 12,5 mm GKF (EI 30)',
  'Przedścianka Rigips 3.22.00 HB PLUS: wolnostojąca CW 50, 2 × 12,5 mm Habito',
  'Suchy tynk Rigips 3.10.00: płyta 12,5 mm na kleju gipsowym'
);
DELETE FROM public.costing_materials m WHERE m.note LIKE '%; 080' AND NOT EXISTS (SELECT 1 FROM public.costing_kit_items i WHERE i.material_id = m.id);
COMMIT;
