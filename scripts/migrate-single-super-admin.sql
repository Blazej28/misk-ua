-- Superadmin jest tylko jeden (administrator aplikacji, bd4@oop.pl).
-- Baza nie pozwoli zapisać drugiego konta z rolą super_admin.
CREATE UNIQUE INDEX IF NOT EXISTS users_single_super_admin ON users ((role)) WHERE role = 'super_admin';
