import { describe, expect, test } from "vitest";
import { decodeCsvBytes, parseCsvText } from "@/lib/csv";

describe("decodeCsvBytes", () => {
  test("reads UTF-8, including a byte order mark", () => {
    const bytes = new TextEncoder().encode("\uFEFFemail;first_name\na@b.hu;Gábor\n");
    const { rows } = parseCsvText(decodeCsvBytes(bytes));
    expect(rows[0]).toEqual({ email: "a@b.hu", first_name: "Gábor" });
  });
  test("falls back to Windows-1250, as Hungarian Excel saves it", () => {
    // "Gábor Őry" in Windows-1250: á = 0xE1, Ő = 0xD5
    const text = [..."email;name\na@b.hu;G"].map((c) => c.charCodeAt(0));
    const bytes = new Uint8Array([...text, 0xe1, ...[..."bor "].map((c) => c.charCodeAt(0)), 0xd5, ...[..."ry\n"].map((c) => c.charCodeAt(0))]);
    const { rows } = parseCsvText(decodeCsvBytes(bytes));
    expect(rows[0]).toEqual({ email: "a@b.hu", name: "Gábor Őry" });
  });
});
