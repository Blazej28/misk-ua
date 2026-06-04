# RLS Security Fix - Quick Reference for DEV

## ⚡ Co robić TERAZ

### 1. Skopiuj SQL Migrację
Zawartość: `scripts/migrate-enable-rls-all-tables.sql`

### 2. Otwórz Supabase Dashboard
```
https://supabase.com/dashboard/project/[YOUR-PROJECT-ID]/sql/new
```

### 3. Wklej SQL i Wykonaj
- Ctrl+A (zaznacz wszystko)
- Ctrl+Enter (Execute)
- Czekaj na "Success"

### 4. Zweryfikuj
Uruchom w tym samym SQL Editor:

```sql
SELECT tablename, rowsecurity 
FROM pg_tables 
WHERE schemaname = 'public'
ORDER BY tablename;
```

✅ **Sukces jeśli:** wszystkie tabele mają `rowsecurity = true`

---

## 🔒 Co Jest Fixowane

| Tabela | Problem | Fix |
|--------|---------|-----|
| `intent_usage_logs` | ❌ Brak RLS | ✅ RLS Enabled + Polityki |
| `notification_history` | ❌ Brak RLS | ✅ RLS Enabled + Polityki |
| `client_notifications` | ❌ Brak RLS | ✅ RLS Enabled + Polityki |
| `accounting_profiles` | ❌ Brak RLS | ✅ RLS Enabled + Polityki |
| + 14 więcej | ❌ Brak RLS | ✅ RLS Enabled + Polityki |

---

## 📋 Checklist Po Wdrożeniu

- [ ] Migracja wykonana bez błędów
- [ ] Verification query pokazuje `rowsecurity = true` dla wszystkich
- [ ] Brak błędów w Supabase logs
- [ ] Frontend aplikacji działa bez zmian
- [ ] Testy integracji przechodzą
- [ ] Data Isolation Test przechodzi (patrz SECURITY_RLS_AUDIT.md)

---

## 🚨 Jeśli Coś Pójdzie Nie Tak

### Błąd: "policy already exists"
**Rozwiązanie:** Migracja jest idempotent - usuń starą migrację albo zanonimuj duplikaty

### Błąd: "relation does not exist"
**Rozwiązanie:** Niektóre tabele mogą nie istnieć - to ok, migracja ma `IF EXISTS`

### Frontend Nie Widzi Danych
**Rozwiązanie:** 
1. Sprawdź JWT token w Frontend (czy ma poprawny `user_id`)
2. Sprawdź czy użytkownik ma dostęp do `company_users`
3. Debug: uruchom verification query z JWT użytkownika

---

## 📚 Dalsze Kroki

1. **Audit pozostałych tabel** - sprawdzić czy wszystkie sensytywne tabele mają RLS
2. **Grant Statements** - zweryfikować że role mają minimalne wymagane uprawnienia
3. **Monitoring** - alerty na niezdane Inserty (zatem możliwe atak)
4. **Dokumentacja** - update README z instrukcjami bezpieczeństwa

---

## 🔗 Powiązane Pliki

- `scripts/migrate-enable-rls-all-tables.sql` - Pełna migracja SQL
- `docs/SECURITY_RLS_AUDIT.md` - Pełny audyt bezpieczeństwa
- `lib/supabase/server.ts` - Service role client (do pisania logów)
- `lib/supabase/client.ts` - Client z RLS (do czytania danych)

