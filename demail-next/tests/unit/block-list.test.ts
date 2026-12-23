import { expect, test } from "vitest";
import { readBlockList } from "@/lib/suppress";

test("reads addresses in the layouts people paste, once each", () => {
  expect(readBlockList('Kovács Anna <Anna@Example.com>; bo@example.com,\n"C" (c@example.com).\n\tmailto:d@example.com\tbo@EXAMPLE.com')).toEqual({
    emails: ["anna@example.com", "bo@example.com", "c@example.com", "d@example.com"], domains: [], shared: [], unreadable: [],
  });
});
test("a company needs the @ in front, and shared providers are refused", () => {
  expect(readBlockList("@Ceg.hu example.com @kovács-kft.hu @gmail.com @freemail.hu bad@ @localhost a@b@c.hu")).toEqual({
    emails: [], domains: ["ceg.hu", "kovács-kft.hu"], shared: ["gmail.com", "freemail.hu"], unreadable: ["bad@", "@localhost", "a@b@c.hu"],
  });
});
test("nothing usable gives nothing", () => expect(readBlockList("Anna, Bo \n")).toEqual({ emails: [], domains: [], shared: [], unreadable: [] }));
