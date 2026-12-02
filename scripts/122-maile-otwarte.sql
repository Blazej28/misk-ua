-- 122: „Ostatnie maile” w Moich dokumentach – nieotwarte maile pogrubione. opened_at = pierwsze otwarcie „Podglądu” (dla całej firmy).
ALTER TABLE public.email_inbound_log ADD COLUMN IF NOT EXISTS opened_at timestamptz;
-- Maile już załatwione albo z odpowiedzią traktujemy jako otwarte.
UPDATE public.email_inbound_log SET opened_at = COALESCE(handled_at, replied_at) WHERE opened_at IS NULL AND (handled_at IS NOT NULL OR replied_at IS NOT NULL);
