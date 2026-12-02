-- Cofnięcie 124: usuwa uprawnienie „fleet” z zapisanych uprawnień.
UPDATE company_users
SET permissions = array_remove(permissions, 'fleet')
WHERE permissions IS NOT NULL
  AND 'fleet' = ANY(permissions);
