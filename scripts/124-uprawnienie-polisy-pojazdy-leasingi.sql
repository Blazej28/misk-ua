-- 124: nowe uprawnienie „Polisy, pojazdy i leasingi” (fleet) w Dostępach firmy.
-- Dotąd Moje polisy i Leasingi wymagały „finance”, a Pojazdy – dostępu do dokumentów.
-- Osoby z zapisanymi uprawnieniami, które mają „finance”, dostają też „fleet”, żeby nikt nie stracił dostępu.
-- (Osoby bez zapisanych uprawnień – permissions IS NULL – dostają je z roli: Właściciel, Administrator, Księgowa.)
UPDATE company_users
SET permissions = array_append(permissions, 'fleet')
WHERE permissions IS NOT NULL
  AND 'finance' = ANY(permissions)
  AND NOT ('fleet' = ANY(permissions));
