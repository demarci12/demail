import { strToU8, Zip, ZipDeflate } from "fflate";
import { contactTable } from "./csv";

const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const relationship = (type: string, target: string) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${type}" Target="${target}"/></Relationships>`;
const files = {
  "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
    <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  </Types>`,
  "_rels/.rels": relationship("officeDocument", "xl/workbook.xml"),
  "xl/workbook.xml": `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Contacts" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": relationship("worksheet", "worksheets/sheet1.xml"),
};

function column(index: number) {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + (n - 1) % 26) + name;
  return name;
}

// Inline strings preserve leading zeros and keep spreadsheet formulas inert.
function xmlRow(values: string[], number: number) {
  const cells = values.map((value, i) => {
    if (!value) return "";
    if (value.length > 32767) throw new Error("Cell exceeds Excel limit");
    const text = value.replace(/_(?=x[\da-f]{4}_)/gi, "_x005F_")
      .replace(/[\p{Cc}\uFFFE\uFFFF]/gu, c => "_x" + c.charCodeAt(0).toString(16).toUpperCase().padStart(4,"0") + "_")
      .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    return `<c r="${column(i)}${number}" t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
  });
  return `<row r="${number}">${cells.join("")}</row>`;
}

// Compress one page at a time so the complete XML worksheet never resides in memory.
export function contactWorkbook(rows: Record<string, unknown>[], names: string[], signal: AbortSignal) {
  let offset = 0;
  let sheet: ZipDeflate;
  let archive: Zip;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      archive = new Zip((error, chunk, final) => {
        if (error) return controller.error(error);
        controller.enqueue(chunk);
        if (final) controller.close();
      });
      for (const [path, content] of Object.entries(files)) {
        const part = new ZipDeflate(path);
        archive.add(part);
        part.push(strToU8(content), true);
      }
      sheet = new ZipDeflate("xl/worksheets/sheet1.xml", { level: 1 });
      archive.add(sheet);
    },
    pull() {
      signal.throwIfAborted();
      const { fields, data } = contactTable(rows.slice(offset, offset + 250), names);
      const prefix = offset ? "" : `<worksheet xmlns="${main}"><sheetData>` + xmlRow(fields, 1);
      const content = data.map((row, i) => xmlRow(row, offset + i + 2)).join("");
      offset += data.length;
      const last = offset === rows.length;
      sheet.push(strToU8(prefix + content + (last ? "</sheetData></worksheet>" : "")), last);
      if (last) archive.end();
    },
    cancel() { archive.terminate(); },
  });
}
