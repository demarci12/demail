export const downloadTypes = {
  csv: "text/csv", json: "application/json", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
export type DownloadFormat = keyof typeof downloadTypes;

// A login redirect or an API error must never become a contact file.
export async function readDownload(response: Response, format: DownloadFormat) {
  const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  const filename = /^attachment; filename="(contacts(?:-partial)?\.(?:csv|json|xlsx))"$/i.exec(response.headers.get("content-disposition") ?? "")?.[1];
  const count = response.headers.get("x-export-rows");
  const partial = response.headers.get("x-export-partial");
  if (!response.ok || response.redirected || type !== downloadTypes[format] ||
      !filename?.endsWith("."+format) || count === null || !/^\d+$/.test(count) ||
      (partial !== "true" && partial !== "false") || (partial === "true") !== filename.includes("-partial")) {
    throw new Error("Invalid contact download");
  }
  const blob = await response.blob();
  if (!blob.size) throw new Error("Empty contact download");
  return { blob, filename, count: Number(count), partial: partial === "true" };
}
