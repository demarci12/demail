import { describe, expect, test } from "vitest";
import { cleanMetadata, ipPrefix } from "@/lib/audit-meta";

describe("ipPrefix", () => {
  test("keeps the /24 of an IPv4 address and the first hop of a forwarded list", () => {
    expect(ipPrefix("203.0.113.77")).toBe("203.0.113.0/24");
    expect(ipPrefix("203.0.113.77, 10.0.0.1")).toBe("203.0.113.0/24");
  });
  test("keeps the first three groups of an IPv6 address", () => {
    expect(ipPrefix("2001:db8:85a3:8d3:1319:8a2e:370:7348")).toBe("2001:db8:85a3::/48");
  });
  test("drops anything else", () => {
    expect(ipPrefix("not an ip")).toBeNull();
    expect(ipPrefix(null)).toBeNull();
  });
});

describe("cleanMetadata", () => {
  test("removes secret-looking keys and non-scalar values", () => {
    expect(cleanMetadata({ role: "admin", api_key: "x", Token: "y", nested: { a: 1 }, n: 2, on: true })).toEqual({ role: "admin", n: 2, on: true });
  });
});
