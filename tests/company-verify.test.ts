import { describe, expect, it } from "vitest";
import {
  holderMatchesCompany,
  needsVerification,
  normalizeName,
} from "@/lib/company-verify/core";

describe("potwierdzenie firmy (NIP)", () => {
  it("wymaga potwierdzenia tylko nowa firma z NIP-em, bez demo", () => {
    expect(needsVerification({ nip: "5260250274" })).toBe(true);
    expect(
      needsVerification({
        nip: "5260250274",
        owner_verified_at: "2026-12-14T10:00:00Z",
      }),
    ).toBe(false);
    expect(needsVerification({ nip: "5260250274", is_demo: true })).toBe(false);
    expect(needsVerification({ nip: null })).toBe(false);
    expect(needsVerification({ nip: "" })).toBe(false);
  });

  it("nazwa bez form prawnych i ogonków", () => {
    expect(normalizeName("„PICO BELLO” Sp. z o.o.")).toBe("pico bello");
    expect(
      normalizeName(
        "Dopieszczanie Wnętrz spółka z ograniczoną odpowiedzialnością",
      ),
    ).toBe("dopieszczanie wnetrz");
    expect(normalizeName("STAVBY KOVÁČ s.r.o.")).toBe("stavby kovac");
  });

  it("posiadacz rachunku = firma", () => {
    expect(
      holderMatchesCompany(
        "PICO BELLO SPOLKA Z OGRANICZONA ODPOWIEDZIALNOSCIA",
        "Pico Bello sp. z o.o.",
      ),
    ).toBe(true);
    expect(
      holderMatchesCompany(
        "JAN KOWALSKI USŁUGI REMONTOWE",
        "Usługi Remontowe Jan Kowalski",
      ),
    ).toBe(true);
    expect(holderMatchesCompany("ANNA NOWAK", "Pico Bello sp. z o.o.")).toBe(
      false,
    );
    expect(holderMatchesCompany("PICO", "Pico Bello sp. z o.o.")).toBe(false);
    expect(holderMatchesCompany(null, "Pico Bello")).toBe(false);
    expect(holderMatchesCompany("SP. Z O.O.", "AB sp. z o.o.")).toBe(false);
  });
});
