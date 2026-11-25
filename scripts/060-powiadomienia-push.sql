-- 060: powiadomienia push (licznik na ikonie aplikacji i dymek systemowy o nowej wiadomości)
-- push_subscriptions: urządzenia/przeglądarki, na których osoba włączyła powiadomienia.
-- Czyta i pisze tylko serwer (service role). Wycofanie: scripts/060-powiadomienia-push-ROLLBACK.sql
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id bigserial PRIMARY KEY,
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user ON public.push_subscriptions (user_id);
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
