-- Nowe konta startują w jasnym motywie (wcześniej domyślnie 'system').
ALTER TABLE users ALTER COLUMN theme_preference SET DEFAULT 'light';

-- Cofnięcie:
-- ALTER TABLE users ALTER COLUMN theme_preference SET DEFAULT 'system';
