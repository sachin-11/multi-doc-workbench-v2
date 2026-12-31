import { randomUUID } from "node:crypto";
import multer from "multer";
import { HttpError } from "./errors.js";
import { detectType } from "./fileTypes.js";

const MAX_FILES = 5;
const MAX_FILE_BYTES = 5 * 1024 * 1024;

export function createUpload(uploadDir: string) {
  return multer({
    storage: multer.diskStorage({
      destination: uploadDir,
      // Never derived from the client's filename. The extension was checked by fileFilter.
      filename: (_req, file, cb) =>
        cb(null, `${randomUUID()}.${detectType(file.originalname, file.mimetype)}`),
    }),
    limits: { files: MAX_FILES, fileSize: MAX_FILE_BYTES },
    defParamCharset: "utf8", // keep non-ASCII filenames intact
    fileFilter: (_req, file, cb) => {
      if (detectType(file.originalname, file.mimetype)) {
        cb(null, true);
        return;
      }
      cb(
        new HttpError(
          415,
          "unsupported_file_type",
          `"${file.originalname}" (${file.mimetype}) is not allowed. Upload .pdf, .txt or .csv files.`,
        ),
      );
    },
  }).array("files");
}
