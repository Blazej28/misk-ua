#!/usr/bin/env bash
# Vercel „Ignored Build Step” (vercel.json ignoreCommand): exit 0 = pomiń build, exit 1 = buduj.
# Budujemy tylko produkcję (main). Podglądy gałęzi są pomijane – kosztowały ok. 100 USD miesięcznie (decyzja właściciela
# 28.12.2026). Zmiany w PR sprawdzają checki GitHub: sprawdzenie, testy-bazy i testy-e2e (z pełnym buildem aplikacji).
# Podgląd na żądanie: dopisz [podglad] w treści ostatniego commita gałęzi.
case "${VERCEL_ENV:-}" in
  preview)
    case "${VERCEL_GIT_COMMIT_MESSAGE:-}" in *'[podglad]'*) exit 1 ;; esac
    echo 'Podgląd pominięty: budujemy tylko produkcję. Podgląd na żądanie: [podglad] w treści commita.'
    exit 0
    ;;
esac
# Produkcja i każdy przypadek niepewny – budujemy
exit 1
