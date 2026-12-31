// The same limits the backend enforces, checked here to give an error per file.
export const MAX_FILES = 5;
const MAX_BYTES = 5 * 1024 * 1024;
const MIME_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  txt: "text/plain",
  csv: "text/csv",
};

export interface RejectedFile {
  name: string;
  error: string;
}

export function checkFiles(files: File[]): { accepted: File[]; rejected: RejectedFile[] } {
  const accepted: File[] = [];
  const rejected: RejectedFile[] = [];
  for (const file of files) {
    const mimeType = MIME_TYPES[file.name.split(".").pop()!.toLowerCase()];
    const reject = (error: string) => rejected.push({ name: file.name, error });
    if (!mimeType) reject("Only .pdf, .txt and .csv files are allowed");
    else if (file.size > MAX_BYTES) reject("Larger than 5 MB");
    else if (accepted.length === MAX_FILES) reject(`Only ${MAX_FILES} files per upload`);
    // Some systems don't know the type of .csv files and leave it blank.
    else accepted.push(file.type ? file : new File([file], file.name, { type: mimeType }));
  }
  return { accepted, rejected };
}
