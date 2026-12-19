import { describe, expect, it } from "vitest";

import { securityHeaders } from "../../src/lib/security-headers";

describe("security headers helper", () => {
  it("sets nosniff", () => {
    expect(securityHeaders().some((h) => h.key === "X-Content-Type-Options")).toBe(
      true,
    );
  });
});
