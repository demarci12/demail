import { strToU8, zipSync, unzipSync } from "fflate";
import { describe, expect, test, vi } from "vitest";
import { applyMapping, guessMapping } from "@/lib/csv";
import { contactSheet, looksZipped, MAX_SHEET_ROWS, readSheet, SheetFailure, sheetToTable } from "@/lib/xlsx";

const workbook = (sheets: string, rels: string, pr = "") =>
  `<?xml version="1.0"?><workbook xmlns:r="r">${pr}<sheets>${sheets}</sheets></workbook>|<Relationships>${rels}</Relationships>`.split("|");
function book(parts: { sheet: string; shared?: string; styles?: string; pr?: string }) {
  const [wb, rels] = workbook('<sheet name="Rejtett" sheetId="1" state="hidden" r:id="rId1"/><sheet name="Lista" sheetId="2" r:id="rId7"/>',
    '<Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId7" Target="worksheets/sheet2.xml"/>', parts.pr);
  return zipSync({
    "xl/workbook.xml": strToU8(wb), "xl/_rels/workbook.xml.rels": strToU8(rels),
    "xl/worksheets/sheet1.xml": strToU8('<worksheet><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>'),
    "xl/worksheets/sheet2.xml": strToU8(`<worksheet><sheetData>${parts.sheet}</sheetData></worksheet>`),
    ...(parts.shared && { "xl/sharedStrings.xml": strToU8(`<sst>${parts.shared}</sst>`) }),
    ...(parts.styles && { "xl/styles.xml": strToU8(parts.styles) }),
  });
}
const code = (run: () => unknown) => {
  try { run(); } catch (e) { return e instanceof SheetFailure ? e.code : e; }
};

describe("readSheet", () => {
  test("reads the first visible sheet, with accents, rich text, gaps and long numbers", () => {
    const cells = readSheet(book({
      shared: '<si><t>Név</t></si><si><t>E-mail cím</t></si><si><r><t xml:space="preserve">Kovács </t></r><r><rPr><b/></rPr><t>Anna</t></r></si><si><t>Kis &amp; T&#225;rsa Kft.</t></si>',
      sheet: '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="D1" t="inlineStr"><is><t>Telefon</t></is></c></row><row r="2"/>' +
        '<row r="3"><c r="A3" t="s"><v>2</v></c><c r="B3" t="str"><f>LOWER("X")</f><v>anna@example.com</v></c><c r="C3" s="1"/><c r="D3"><v>3.612345678E10</v></c><c r="E3" t="s"><v>3</v></c></row>',
    }));
    expect(cells).toEqual([["Név", "E-mail cím", "", "Telefon"], [], ["Kovács Anna", "anna@example.com", "", "36123456780", "Kis & Társa Kft."]]);
    const { headers, rows } = sheetToTable(cells);
    expect(headers).toEqual(["Név", "E-mail cím", "Telefon", "Column 5"]);
    expect(applyMapping(rows, guessMapping(headers, rows))).toEqual([
      { first_name: "Anna", last_name: "Kovács", email: "anna@example.com", phone: "36123456780", custom: { "Column 5": "Kis & Társa Kft." } },
    ]);
  });
  test("shows dates as dates and other numbers as they are", () => {
    const styles = '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="0.0&quot; day&quot;"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>';
    const sheet = '<row><c><v>45000</v></c><c s="1"><v>45000</v></c><c s="2"><v>45000.75</v></c><c s="3"><v>45000</v></c><c><v>0.30000000000000004</v></c><c t="b"><v>1</v></c><c t="e"><v>#N/A</v></c></row>';
    expect(readSheet(book({ styles, sheet }))).toEqual([["45000", "2023-03-15", "2023-03-15", "45000", "0.3", "true", ""]]);
    expect(readSheet(book({ styles, sheet: '<row><c s="1"><v>43538</v></c></row>', pr: '<workbookPr date1904="1"/>' }))).toEqual([["2023-03-15"]]);
  });
  test("says what is wrong with a file it cannot read", () => {
    const old = new Uint8Array(600);
    old.set([0xd0, 0xcf, 0x11, 0xe0]);
    expect(code(() => readSheet(old))).toBe("old_excel");
    const locked = old.slice();
    [..."EncryptedPackage"].forEach((c, i) => { locked[512 + i * 2] = c.charCodeAt(0); });
    expect(code(() => readSheet(locked))).toBe("locked");
    expect(code(() => readSheet(zipSync({ "word/document.xml": strToU8("<x/>") })))).toBe("damaged");
    expect(code(() => readSheet(new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3])))).toBe("damaged");
  });
  test("keeps repeated and missing column names apart", () => {
    expect(sheetToTable([["Email", "Email", "", ""], ["a@b.hu", "c@d.hu", "x", ""]])).toEqual({
      headers: ["Email", "Email_1", "Column 3"], rows: [{ Email: "a@b.hu", Email_1: "c@d.hu", "Column 3": "x" }],
    });
  });
});

test("nonempty columns outside the supported sheet cannot silently lose an opt-out", () => {
  const sheet = '<row><c r="A1" t="inlineStr"><is><t>Email</t></is></c><c r="GS1" t="inlineStr"><is><t>Unsubscribed</t></is></c></row>';
  expect(code(() => readSheet(book({ sheet })))).toBe("too_large");
  expect(readSheet(book({ sheet: '<row><c r="GS1"></c></row>' }))).toEqual([[]]);
});

test("contact sheets refuse duplicate trimmed headers and ambiguous cell coordinates", () => {
  expect(contactSheet([[],["Email","Opt out"," Opt out "],["a@example.org","no","yes"]])).toBeNull();
  expect(contactSheet([])).toEqual({headers:[],rows:[]});
  expect(contactSheet([["Column 2",""],["A","B"],["C"]])).toEqual({
    headers:["Column 2","Column 2_1"],rows:[{"Column 2":"A","Column 2_1":"B"},{"Column 2":"C","Column 2_1":""}],
  });
  expect(code(() => readSheet(book({sheet:'<row><c r="1"><v>1</v></c></row>'})))).toBe("damaged");
});

test("supports absolute worksheet targets, sparse formats, booleans and XML escapes", () => {
  const [wb, rels] = workbook('<sheet r:id="r1"/>', '<Relationship Id="r1" Target="/xl/worksheets/list.xml"/>');
  const bytes = zipSync({
    "xl/workbook.xml": strToU8(wb), "xl/_rels/workbook.xml.rels": strToU8(rels),
    "xl/styles.xml": strToU8('<styleSheet><numFmt/><numFmt formatCode="yyy"/><cellXfs><xf/></cellXfs></styleSheet>'),
    "xl/worksheets/list.xml": strToU8(`<row><c t='b'><v>0</v></c><c t="s"><v>99</v></c><c><v>NaN</v></c><c t="inlineStr"><is><t>&#x41;&#66;&#0;&unknown;</t></is></c></row>`),
  });
  expect(looksZipped(bytes)).toBe(true);
  expect(looksZipped(new Uint8Array())).toBe(false);
  expect(readSheet(bytes)).toEqual([["false","","NaN","AB&unknown;"]]);
});

test("refuses a worksheet above the row limit even for empty rows", () => {
  expect(code(() => readSheet(book({sheet:"<row/>".repeat(MAX_SHEET_ROWS+1)})))).toBe("too_large");
});

test("duplicate cell references cannot silently replace an opt-out", () => {
  const sheet = '<row><c r="A1" t="b"><v>1</v></c><c r="A1" t="b"><v>0</v></c></row>';
  expect(code(() => readSheet(book({sheet})))).toBe("damaged");
});

vi.mock("fflate", async original => {
  const actual = await original<typeof import("fflate")>();
  return { ...actual, unzipSync: vi.fn(actual.unzipSync) };
});

test("rejects oversized worksheet metadata before extraction", () => {
  vi.mocked(unzipSync).mockImplementationOnce((_bytes, options) => {
    options?.filter?.({name:"xl/worksheets/sheet1.xml",originalSize:101 * 1024 * 1024, size:150_000, compression:8, attrs:0, mtime:new Date()});
    return {};
  });
  expect(code(() => readSheet(new Uint8Array()))).toBe("too_large");
});
