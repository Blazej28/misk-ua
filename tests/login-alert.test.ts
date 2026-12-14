import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/server", () => ({
  createServiceRoleClient: () => ({}),
}));
vi.mock("@/lib/push/send", () => ({ sendPushToUser: async () => 0 }));
vi.mock("@/lib/team-server", () => ({ appUrl: () => "https://example.test" }));
vi.mock("@/lib/email/send", () => ({
  emailConfigured: () => false,
  sendEmail: async () => ({ id: "x" }),
  textToHtml: (t: string) => t,
}));

import {
  ALERT_AFTER,
  describeDevice,
  firstTotpAlert,
  shouldAlert,
} from "@/lib/auth/login-alert";
import { EMAIL_MAX, WINDOW_MS } from "@/lib/auth/login-throttle";
import { LOGIN_ALERT_T } from "@/lib/auth/auth-texts";

describe("alert o próbach logowania", () => {
  it("alert po 3. próbie i przy blokadzie, nie przy każdej", () => {
    expect(shouldAlert(1)).toBe(false);
    expect(shouldAlert(2)).toBe(false);
    expect(shouldAlert(ALERT_AFTER)).toBe(true);
    expect(shouldAlert(ALERT_AFTER + 1)).toBe(false);
    expect(shouldAlert(EMAIL_MAX)).toBe(true);
    expect(shouldAlert(EMAIL_MAX + 1)).toBe(false);
  });

  it("alert 2FA raz na okno limitu dla konta", () => {
    const t = 1_000_000;
    expect(firstTotpAlert("u1", t)).toBe(true);
    expect(firstTotpAlert("u1", t + 1000)).toBe(false);
    expect(firstTotpAlert("u2", t + 1000)).toBe(true);
    expect(firstTotpAlert("u1", t + WINDOW_MS + 1)).toBe(true);
  });

  it("urządzenie opisane w języku wersji", () => {
    const ua =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1";
    expect(describeDevice(ua)).toBe(`${LOGIN_ALERT_T.device.phone}, Safari`);
    expect(describeDevice(null)).toBe(LOGIN_ALERT_T.device.desktop);
  });

  it("treść: blokada i 2FA", () => {
    const base = {
      count: 10,
      when: "01.01.2026, 10:00",
      device: "komputer",
      ip: "1.2.3.4",
    };
    expect(
      LOGIN_ALERT_T.body({ ...base, kind: "password", blocked: true }),
    ).toContain("1.2.3.4");
    expect(
      LOGIN_ALERT_T.body({ ...base, kind: "totp", blocked: false }),
    ).not.toContain("10 nieudanych");
  });
});
