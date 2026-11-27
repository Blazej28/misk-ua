-- Wycofanie 084: usuwa zestawy Rigips dodane w 084 i materiały dodane w 084, których nie używa żaden inny zestaw.
-- Pozycje cennika z przypisanym takim zestawem tracą przypisanie (kit_id = NULL), ceny pozycji zostają.
BEGIN;
DELETE FROM public.costing_kits WHERE name IN (
  'Ściana działowa Rigips 3.40.012: CW 50 zagęszczone, 1 × 12,5 mm obustronnie, wełna 50 mm',
  'Ściana działowa Rigips 3.40.013: 2 × CW 50 skręcone, 1 × 12,5 mm obustronnie, wełna 50 mm',
  'Ściana działowa Rigips 3.40.014: 2 × CW 50 skręcone, gęściej, 1 × 12,5 mm obustronnie, wełna 50 mm',
  'Ściana działowa Rigips 3.40.015: 2 × CW 50 skręcone, najgęściej, 1 × 12,5 mm obustronnie, wełna 50 mm',
  'Ściana działowa Rigips 3.40.021: CW 75 zagęszczone, 1 × 12,5 mm obustronnie, wełna 50 mm',
  'Ściana działowa Rigips 3.40.022: CW 75 zagęszczone, 1 × 12,5 mm obustronnie, wełna 50 mm',
  'Ściana działowa Rigips 3.40.023: 2 × CW 75 skręcone, 1 × 12,5 mm obustronnie, wełna 50 mm',
  'Ściana działowa Rigips 3.40.024: 2 × CW 75 skręcone, gęściej, 1 × 12,5 mm obustronnie, wełna 50 mm',
  'Ściana działowa Rigips 3.40.025: 2 × CW 75 skręcone, najgęściej, 1 × 12,5 mm obustronnie, wełna 50 mm',
  'Ściana działowa Rigips 3.40.031: CW 100 zagęszczone, 1 × 12,5 mm obustronnie, wełna 50 mm',
  'Ściana działowa Rigips 3.40.033: 2 × CW 100 skręcone, 1 × 12,5 mm obustronnie, wełna 50 mm',
  'Ściana działowa Rigips 3.40.034: 2 × CW 100 skręcone, gęściej, 1 × 12,5 mm obustronnie, wełna 50 mm',
  'Ściana działowa Rigips 3.38.011: CW 50, płyta PRO + Rigidur H',
  'Ściana działowa Rigips 3.38.012: CW 75, płyta PRO + Rigidur H',
  'Ściana działowa Rigips 3.38.013: CW 100, płyta PRO + Rigidur H',
  'Ściana działowa Rigips 3.39.011: podwójny ruszt CW 50 (międzylokalowa), płyta PRO + Rigidur H',
  'Ściana działowa Rigips 3.39.013: podwójny ruszt CW 100, płyta PRO + Rigidur H',
  'Ściana działowa Rigips 3.39.051: podwójny ruszt CW 50 rozsunięty (instalacyjna), płyta PRO + Rigidur H',
  'Ściana działowa Rigips 3.39.052: podwójny ruszt CW 75 rozsunięty (instalacyjna), płyta PRO + Rigidur H',
  'Ściana działowa Rigips 3.39.053: podwójny ruszt CW 100 rozsunięty (instalacyjna), płyta PRO + Rigidur H',
  'Ściana instalacyjna Rigips 3.39.041: podwójny ruszt CW 50, płyta PRO + Rigidur H (łazienki)',
  'Ściana działowa Rigips 3.40.03 AKU: CW 100 Aku, 1 × 12,5 mm PRO Aku obustronnie, wełna 100 mm',
  'Ściana działowa Rigips 3.40.05 AKU: CW 75 Aku, 2 × 12,5 mm PRO Aku obustronnie, wełna 75 mm',
  'Ściana działowa Rigips 3.41.021 AKU: podwójny ruszt CW 75 Aku, 2 × PRO Aku + płyta środkowa, wełna 2 × 75 mm',
  'Ściana działowa Rigips 3.41.01: podwójny ruszt CW 50, 2 × 12,5 mm obustronnie, wełna 2 × 50 mm',
  'Ściana wysoka Rigips 3.40.101: CW 100, 2 × 12,5 mm Fire+ DF obustronnie, wełna 100 mm',
  'Ściana wysoka Rigips 3.40.111: 2 × CW 100 skręcone, 2 × 12,5 mm Fire+ DF obustronnie, wełna 100 mm',
  'Ściana wysoka Rigips 3.40.131: 4 × CW 100, 2 × 15 mm Fire+ DF obustronnie, wełna 350 mm',
  'Ściana działowa Rigips 3.40.01 DURA: CW 50, 1 × 12,5 mm Duraline obustronnie (odporna na uderzenia)',
  'Ściana działowa Rigips 3.40.01 X OCEAN: Hydroprofil CW 50, 1 × 12,5 mm Glasroc X obustronnie (pom. mokre)',
  'Ściana działowa Rigips 3.37.011: Hydroprofil CW 50, 1 × 12,5 mm AQUAROC obustronnie (pom. mokre)',
  'Ściana działowa Rigips 3.37.021: Hydroprofil CW 50, 2 × PRO z jednej strony, AQUAROC z drugiej (pom. mokre)',
  'Ściana działowa Rigips 3.65.011: CW 50, 1 × 12,5 mm Rigidur H obustronnie, wełna 50 mm'
);
DELETE FROM public.costing_materials m WHERE m.note LIKE '%; 084' AND NOT EXISTS (SELECT 1 FROM public.costing_kit_items i WHERE i.material_id = m.id);
COMMIT;
