# RLS Verification Test Suite

Kompletny zestaw testów do weryfikacji Row Level Security na produkcji.

## Setup Test Environment

### 1. Przygotuj Test Data

```sql
-- Jako SERVICE ROLE (backend/admin)
-- Stwórz 2 testowe firmy
INSERT INTO public.companies (id, name, nip, status, created_by, created_at)
VALUES 
  ('company-test-1', 'Test Company 1', '1234567890', 'active', 'admin-user', now()),
  ('company-test-2', 'Test Company 2', '0987654321', 'active', 'admin-user', now());

-- Stwórz 2 testowych użytkowników
INSERT INTO public.users (id, email, role, created_at)
VALUES 
  ('user-test-1', 'test1@company1.com', 'accountant', now()),
  ('user-test-2', 'test2@company2.com', 'client', now());

-- Przypisz użytkowników do firm
INSERT INTO public.company_users (user_id, company_id, role, created_at)
VALUES 
  ('user-test-1', 'company-test-1', 'accountant', now()),
  ('user-test-2', 'company-test-2', 'client', now());

-- Stwórz testowe logi intencji
INSERT INTO public.intent_usage_logs (id, user_id, company_id, intent_key, confidence_score, created_at)
VALUES 
  ('log-test-1', 'user-test-1', 'company-test-1', 'ask_invoice', 95, now()),
  ('log-test-2', 'user-test-2', 'company-test-2', 'ask_payment', 87, now()),
  ('log-test-3', 'user-test-1', 'company-test-1', 'ask_deadline', 91, now());

-- Verify data inserted
SELECT * FROM public.intent_usage_logs ORDER BY created_at;
```

---

## Test 1: RLS Is Enabled

**Cel:** Potwierdzić że RLS jest włączony na tabelach

```sql
SELECT tablename, rowsecurity
FROM pg_tables
WHERE tablename IN (
  'intent_usage_logs',
  'notification_history',
  'client_notifications',
  'accounting_profiles'
)
ORDER BY tablename;
```

**Oczekiwany wynik:**
```
tablename              | rowsecurity
-----------------------+----------
accounting_profiles    | true
client_notifications   | true
intent_usage_logs      | true
notification_history   | true
```

**Status:** ✅ PASS jeśli wszystkie mają `true`

---

## Test 2: Policies Are Installed

**Cel:** Potwierdzić że polityki RLS są zainstalowane

```sql
SELECT 
  tablename,
  policyname,
  roles,
  qual,
  with_check
FROM pg_policies
WHERE tablename = 'intent_usage_logs'
ORDER BY policyname;
```

**Oczekiwany wynik (co najmniej):**
```
tablename          | policyname                              | roles
-------------------+-----------------------------------------+------------------
intent_usage_logs  | Service role full access...            | {service_role}
intent_usage_logs  | Users can view their company intent... | {authenticated}
```

**Status:** ✅ PASS jeśli co najmniej 2 polityki istnieją

---

## Test 3: Service Role Has Full Access

**Cel:** Potwierdzić że service_role (backend) vidzi wszystkie dane

```sql
-- Wykonaj JAKO SERVICE ROLE
SET ROLE service_role;

SELECT id, user_id, company_id, intent_key FROM public.intent_usage_logs ORDER BY id;

-- Reset role
RESET ROLE;
```

**Oczekiwany wynik:**
```
id           | user_id     | company_id     | intent_key
-------------+-------------+----------------+------------------
log-test-1   | user-test-1 | company-test-1 | ask_invoice
log-test-2   | user-test-2 | company-test-2 | ask_payment
log-test-3   | user-test-1 | company-test-1 | ask_deadline
```

**Status:** ✅ PASS jeśli wszystkie 3 rekordy widoczne

---

## Test 4: User From Company-1 Sees Only Company-1 Logs

**Cel:** Potwierdzić data isolation między firmami

```sql
-- Wyemuluj zalogowanego użytkownika z company-1
SET LOCAL auth.uid = 'user-test-1';

SELECT id, user_id, company_id, intent_key FROM public.intent_usage_logs ORDER BY id;

-- Reset
RESET auth.uid;
```

**Oczekiwany wynik:**
```
id           | user_id     | company_id     | intent_key
-------------+-------------+----------------+------------------
log-test-1   | user-test-1 | company-test-1 | ask_invoice
log-test-3   | user-test-1 | company-test-1 | ask_deadline
```

**Status:** ✅ PASS jeśli TYLKO 2 rekordy z company-test-1 widoczne (log-test-2 powinien być niewidoczny)

---

## Test 5: User From Company-2 Sees Only Company-2 Logs

**Cel:** Potwierdzić że user-test-2 nie widzi logów z company-test-1

```sql
-- Wyemuluj zalogowanego użytkownika z company-2
SET LOCAL auth.uid = 'user-test-2';

SELECT id, user_id, company_id, intent_key FROM public.intent_usage_logs ORDER BY id;

-- Reset
RESET auth.uid;
```

**Oczekiwany wynik:**
```
id           | user_id     | company_id     | intent_key
-------------+-------------+----------------+------------------
log-test-2   | user-test-2 | company-test-2 | ask_payment
```

**Status:** ✅ PASS jeśli TYLKO 1 rekord z company-test-2 widoczny (log-test-1 i log-test-3 powinny być niewidoczne)

---

## Test 6: Anonymous User Cannot Access

**Cel:** Potwierdzić że anonimowy użytkownik nie ma dostępu

```sql
-- Wyemuluj anonimowego użytkownika (brak auth.uid)
-- Resetuj sesję w nowym query window i spróbuj:

SET ROLE anon;

SELECT id, user_id, company_id FROM public.intent_usage_logs;

-- Powinien zwrócić błąd lub 0 rekordów
RESET ROLE;
```

**Oczekiwany wynik:**
```
ERROR: new row violates row-level security policy
```

lub

```
(0 rows)
```

**Status:** ✅ PASS jeśli brak dostępu

---

## Test 7: INSERT/UPDATE/DELETE By Authenticated User Is Blocked

**Cel:** Potwierdzić że users nie mogą pisać do logów (tylko service_role)

```sql
-- Wyemuluj authenticated user
SET LOCAL auth.uid = 'user-test-1';

-- Spróbuj INSERT
INSERT INTO public.intent_usage_logs (user_id, company_id, intent_key, confidence_score)
VALUES ('user-test-1', 'company-test-1', 'hack_attempt', 50);

-- Powinien zwrócić błąd:
-- ERROR: new row violates row-level security policy
```

**Status:** ✅ PASS jeśli INSERT zablokowany

---

## Test 8: Multiple Companies Access Works Correctly

**Cel:** Potwierdzić że user z dostępem do 2 firm widzi logi z obu

```sql
-- Daj user-test-1 dostęp do obu firm
INSERT INTO public.company_users (user_id, company_id, role, created_at)
VALUES ('user-test-1', 'company-test-2', 'accountant', now());

-- Wyemuluj user-test-1
SET LOCAL auth.uid = 'user-test-1';

SELECT id, user_id, company_id, intent_key FROM public.intent_usage_logs ORDER BY company_id, id;

-- Reset
RESET auth.uid;
```

**Oczekiwany wynik:**
```
id           | user_id     | company_id     | intent_key
-------------+-------------+----------------+------------------
log-test-1   | user-test-1 | company-test-1 | ask_invoice
log-test-3   | user-test-1 | company-test-1 | ask_deadline
log-test-2   | user-test-2 | company-test-2 | ask_payment    <- WIDOCZNY bo user-test-1 ma dostęp do company-test-2
```

**Status:** ✅ PASS jeśli wszystkie 3 rekordy widoczne dla user-test-1

---

## Cleanup Test Data

```sql
-- Po testach, wyczyść dane (jako SERVICE ROLE)
DELETE FROM public.intent_usage_logs WHERE id LIKE 'log-test-%';
DELETE FROM public.company_users WHERE user_id LIKE 'user-test-%';
DELETE FROM public.users WHERE id LIKE 'user-test-%';
DELETE FROM public.companies WHERE id LIKE 'company-test-%';
```

---

## Test Results Summary

| Test | Status | Notes |
|------|--------|-------|
| 1. RLS Enabled | ⬜ | Uruchom Test 1 |
| 2. Policies Installed | ⬜ | Uruchom Test 2 |
| 3. Service Role Full Access | ⬜ | Uruchom Test 3 |
| 4. Company-1 Isolation | ⬜ | Uruchom Test 4 |
| 5. Company-2 Isolation | ⬜ | Uruchom Test 5 |
| 6. Anon User Blocked | ⬜ | Uruchom Test 6 |
| 7. User INSERT Blocked | ⬜ | Uruchom Test 7 |
| 8. Multi-Company Access | ⬜ | Uruchom Test 8 |

**Ogółem:** 0/8 PASSED

---

## Troubleshooting

### Test Nie Przechodzi? Sprawdź:

**❌ Test 1 & 2 - RLS Nie Włączony**
```
Rozwiązanie: Uruchom migrację: scripts/migrate-enable-rls-all-tables.sql
```

**❌ Test 4 & 5 - Data Isolation Nie Działa**
```
Sprawdź:
1. Czy company_users ma poprawne wpisy?
   SELECT * FROM company_users WHERE user_id = 'user-test-1';
   
2. Czy polityka kwalifikacyjna jest prawidłowa?
   SELECT qual FROM pg_policies WHERE tablename = 'intent_usage_logs' AND policyname LIKE '%Users can view%';
```

**❌ Test 7 - INSERT Nie Jest Zablokowany**
```
Rozwiązanie: Sprawdź czy polityki FOR INSERT/UPDATE/DELETE są zdefiniowane
SELECT * FROM pg_policies WHERE tablename = 'intent_usage_logs';
```

---

## Production Monitoring

Po wdrożeniu RLS, monitoruj:

```sql
-- Query co godzinę - czy nie ma anomalii w liczbie access
SELECT DATE(created_at) as date, COUNT(*) as log_count
FROM public.intent_usage_logs
GROUP BY DATE(created_at)
ORDER BY date DESC
LIMIT 7;

-- Sprawdź czy są błędy RLS w logach Supabase
-- Supabase Dashboard > Logs > Functions
-- Szukaj: "row level security" lub "violates row-level security policy"
```

