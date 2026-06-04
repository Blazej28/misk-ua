# Audyt Bezpieczeństwa RLS - SuperKsięgowa

## Podsumowanie

Przeprowadzono audyt Row Level Security (RLS) w bazie danych Supabase. Znaleziono **problem z RLS** na tabeli `public.intent_usage_logs` oraz innych tabelach przechowujących wrażliwe dane.

**Status:** Migracja już przygotowana, oczekuje na wdrożenie.

---

## Problem #1: Brak RLS na `public.intent_usage_logs`

### Opis Problemu
- **Tabela:** `public.intent_usage_logs`
- **Typ:** Logi użytkownika (wrażliwe dane)
- **Problem:** RLS nie jest włączony
- **Skutek:** Bez RLS, dane mogą być dostępne dla wszystkich zalogowanych użytkowników zamiast tylko dla ich własnej firmy

### Dane Przechowywane w Tabeli
```
- user_id (który użytkownik)
- company_id (która firma)
- intent_key (jakie intencje użytkownik wysyłał)
- confidence_score (dokładność rozpoznania)
- response_key (jaka odpowiedź)
- metadata (dodatkowe dane)
```

### Ryzyko Bezpieczeństwa
- **Narażenie Danych Konkurentów:** Użytkownik firmy A może zobaczyć logi użytkownika firmy B
- **Wyciek Wzorców Biznesowych:** Można by było zobaczyć jakie pytania/intencje wpisują użytkownicy konkurencji
- **Narażenie Prywatności:** Historia interakcji użytkownika widoczna dla osób z innych firm

### Docelowy Model Dostępu

| Rola | Uprawnienia |
|------|-------------|
| `service_role` | Pełny dostęp (backend, API) |
| `authenticated` | Przegląd logów własnej firmy (SELECT gdzie company_id należy do firmy użytkownika) |
| `anon` | Brak dostępu |

---

## Rozwiązanie

### Migracja SQL

Migracja `migrate-enable-rls-all-tables.sql` zawiera **pełne rozwiązanie**:

#### 1. Włączenie RLS
```sql
ALTER TABLE public.intent_usage_logs ENABLE ROW LEVEL SECURITY;
```

#### 2. Polityka dla service_role (backend)
```sql
CREATE POLICY "Service role full access on intent_usage_logs"
ON public.intent_usage_logs FOR ALL
TO service_role
USING (true)
WITH CHECK (true);
```
- Service role ma pełny dostęp (potrzebny dla operacji администаторskich, logowania, czyszczenia)

#### 3. Polityka dla authenticated users (klienci/księgowi)
```sql
CREATE POLICY "Users can view their company intent logs"
ON public.intent_usage_logs FOR SELECT
TO authenticated
USING (
  company_id IN (
    SELECT company_id FROM public.company_users 
    WHERE user_id = auth.uid()
  )
);
```
- Użytkownik widzi logów tylko dla firm, do których ma dostęp
- To gwarantuje **data isolation** między firmami
- Brak INSERT/UPDATE/DELETE dla authenticated users (tylko service role może pisać logi)

---

## Pozostałe Tabele z RLS

Migracja włącza RLS i tworzy polityki dla:

### Tabele Logów i Historii
- `notification_history` - Historia powiadomień
- `ai_document_analysis` - Analiza dokumentów przez AI
- `intent_usage_logs` - **Logi intencji użytkownika** (PROBLEM)

### Tabele Użytkownika i Firmy
- `client_notifications` - Notyfikacje dla klienta
- `accounting_profiles` - Profile księgowych
- `company_phones` - Numery telefonów firmy

### Tabele Konfiguracyjne
- `message_templates` - Szablony wiadomości
- `conversations` - Rozmowy
- `monthly_checklists` - Checklisty
- `checklist_items` - Elementy checklisty

### Tabele Podatków
- `tax_obligations` - Zobowiązania podatkowe
- `tax_obligations_summary` - Zestawienie zobowiązań

### Tabele AI
- `intent_patterns` - Wzorce intencji (globalne)
- `intent_responses` - Odpowiedzi intencji (globalne)
- `faq_patterns` - Wzorce FAQ (globalne)

---

## Instrukcja Wdrożenia

### Krok 1: Wykonaj Migrację w Supabase

#### Opcja A: Supabase Dashboard
1. Przejdź do [Supabase Dashboard](https://supabase.com/dashboard)
2. Otwórz projekt
3. Przejdź do SQL Editor
4. Utwórz nowy query
5. Skopiuj zawartość `scripts/migrate-enable-rls-all-tables.sql`
6. Wykonaj (`Run` / Cmd+Enter)
7. Poczekaj na potwierdzenie

#### Opcja B: CLI (jeśli dostępne)
```bash
supabase migration push scripts/migrate-enable-rls-all-tables.sql
```

### Krok 2: Weryfikacja

Uruchom verification query w Supabase SQL Editor:

```sql
-- Sprawdź czy RLS jest włączone
SELECT tablename, rowsecurity 
FROM pg_tables 
WHERE schemaname = 'public'
ORDER BY tablename;
```

Oczekiwany wynik: wszystkie tabele powinny mieć `rowsecurity = true`

### Krok 3: Test Data Isolation

Uruchom test izolacji danych (patrz poniżej).

---

## Verification Checklist

### Test 1: RLS Jest Włączony
```sql
SELECT tablename, rowsecurity 
FROM pg_tables 
WHERE tablename = 'intent_usage_logs';
-- Oczekiwany wynik: rowsecurity = true
```

### Test 2: Polityki Są Zainstalowane
```sql
SELECT schemaname, tablename, policyname 
FROM pg_policies 
WHERE tablename = 'intent_usage_logs'
ORDER BY policyname;
-- Oczekiwane 2 polityki:
-- 1. "Service role full access on intent_usage_logs"
-- 2. "Users can view their company intent logs"
```

### Test 3: Data Isolation (Miała użytkownika z innej firmy)

**Setup:**
```sql
-- Jako service_role, wstaw testowe dane
INSERT INTO public.intent_usage_logs (id, user_id, company_id, intent_key, confidence_score, created_at)
VALUES 
  ('log-1', 'user-a', 'company-1', 'ask_invoice', 95, now()),
  ('log-2', 'user-b', 'company-2', 'ask_payment', 87, now());

-- Przypisz użytkowników do firm
INSERT INTO public.company_users (user_id, company_id, role)
VALUES 
  ('user-a', 'company-1', 'accountant'),
  ('user-b', 'company-2', 'client');
```

**Test:**
```sql
-- Jako user-a (należy do company-1)
SELECT * FROM public.intent_usage_logs;
-- Powinny być widoczne TYLKO: log-1 (company-1)
-- log-2 z company-2 nie powinien być widoczny

-- Jako user-b (należy do company-2)
SELECT * FROM public.intent_usage_logs;
-- Powinny być widoczne TYLKO: log-2 (company-2)
-- log-1 z company-1 nie powinien być widoczny
```

### Test 4: Service Role Ma Pełny Dostęp

```sql
-- Jako service_role (backend)
SELECT * FROM public.intent_usage_logs;
-- Powinny być widoczne WSZYSTKIE rekordy (log-1 i log-2)
```

---

## Implikacje dla Kodu

### Dla Endpointów GET (czytanie logów)
```typescript
// ❌ BYŁO (bez RLS, musi filtrować w aplikacji)
const logs = await supabase
  .from('intent_usage_logs')
  .select('*')
  .eq('company_id', companyId);  // Ręczne filtrowanie!

// ✅ JEST (z RLS, Supabase filtruje automatycznie)
const logs = await supabase
  .from('intent_usage_logs')
  .select('*');  // Supabase automatycznie dodaje warunek: company_id IN (firmy użytkownika)
```

### Dla Endpointów INSERT (pisanie logów)
```typescript
// Service role musi pisać logi (admins nie mogą poprzez UI)
const { error } = await supabaseServiceRole
  .from('intent_usage_logs')
  .insert({
    user_id: userId,
    company_id: companyId,
    intent_key: 'ask_invoice',
    confidence_score: 95,
  });
```

---

## Wskazówki Bezpieczeństwa

### ✅ Dobre Praktyki
1. **Service Role w Backend:** Używaj `createServiceRoleClient()` do logowania
2. **User Session w Frontend:** Używaj `createClientComponent()` do czytania danych
3. **Zawsze Testuj:** Po zmianach RLS, uruchom verification query
4. **Dokumentuj:** Każda zmiana RLS powinna być w komentarzu w SQL

### ⚠️ Częste Błędy
1. **Zapomnienie Company_id:** RLS musi widzieć `company_id` aby filtrować
2. **Brak Subquery:** Join z `company_users` jest konieczny do sprawdzenia dostępu
3. **Testowanie Bez Credentials:** Test RLS wymaga JWT tokenu z poprawnym `user_id`

---

## Ślady Audjtu

- **Data Audytu:** 2026-06-04
- **Status:** Migracja przygotowana, czeka na wdrożenie
- **Następny Krok:** Wykonaj migrację w Supabase Dashboard
- **Kontakt:** DEV team

