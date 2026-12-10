-- UA 225 – „Zostań protokolantem firmy” (Станьте укладачем протоколів фірми, 10.12.2026).
-- Zleceniodawca (firma A) wysyła podwykonawcy (firma B) link z prośbą o zostanie jego protokolantem.
-- Właściciel/administrator firmy B przyjmuje prośbę jednym kliknięciem z linku – wtedy osoba z firmy A
-- dostaje w firmie B aktywny wiersz protocol_writers (dane zleceniodawcy = firma A), a wpis trafia do historii dostępów B.
-- Nikt nie dodaje się sam: wiersz protokolanta powstaje dopiero po kliknięciu linku przez firmę B.
-- Zmiany wyłącznie addytywne. Cofnięcie: 225-zostan-protokolantem-ROLLBACK.sql

CREATE TABLE IF NOT EXISTS public.protocol_writer_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token text UNIQUE,
  -- Firma zleceniodawcy i osoba, która zostanie protokolantem
  from_company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  from_user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  writer_name text NOT NULL,
  writer_email text,
  -- Dane zleceniodawcy wpisane protokolantowi (client_name, client_nip, client_address, site, contract_number)
  defaults jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Do kogo (podwykonawca) – tylko podpowiedź, przyjąć może każda firma, w której klikający jest właścicielem/administratorem
  target_name text,
  target_nip text,
  target_email text,
  note text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'cancelled')),
  company_id text REFERENCES public.companies(id) ON DELETE SET NULL,
  writer_id uuid REFERENCES public.protocol_writers(id) ON DELETE SET NULL,
  accepted_by text,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 days')
);
CREATE INDEX IF NOT EXISTS protocol_writer_offers_from_idx ON public.protocol_writer_offers (from_company_id, created_at DESC);

-- Tylko serwer (klucz serwisowy) – klucz publiczny nie ma dostępu
ALTER TABLE public.protocol_writer_offers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.protocol_writer_offers FROM anon, authenticated;
