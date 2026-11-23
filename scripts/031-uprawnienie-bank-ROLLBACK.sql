-- Cofnięcie 031: usuwa 'bank' z zapisanych uprawnień (kod sprzed 031 go nie zna i i tak ignoruje).
UPDATE company_users SET permissions = array_remove(permissions, 'bank') WHERE permissions IS NOT NULL AND 'bank' = ANY(permissions);
UPDATE company_invitations SET permissions = array_remove(permissions, 'bank') WHERE 'bank' = ANY(permissions);
