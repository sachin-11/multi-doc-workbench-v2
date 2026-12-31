import path from "node:path";

export type DocumentType = "pdf" | "txt" | "csv";

const MIME_TYPES: Record<DocumentType, readonly string[]> = {
  pdf: ["application/pdf"],
  txt: ["text/plain"],
  // Browsers on Windows with Excel installed report .csv as application/vnd.ms-excel.
  csv: ["text/csv", "application/csv", "application/vnd.ms-excel"],
};

/** Returns the type only when the extension and the MIME type agree. */
export function detectType(filename: string, mimeType: string): DocumentType | undefined {
  const extension = path.extname(filename).slice(1).toLowerCase();
  if (extension !== "pdf" && extension !== "txt" && extension !== "csv") return undefined;
  return MIME_TYPES[extension].includes(mimeType.toLowerCase()) ? extension : undefined;
}
