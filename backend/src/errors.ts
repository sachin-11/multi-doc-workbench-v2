import type { ErrorRequestHandler, RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound: RequestHandler = (req) => {
  throw new HttpError(404, "not_found", `No route for ${req.method} ${req.path}`);
};

function toHttpError(err: unknown): HttpError | undefined {
  if (err instanceof HttpError) return err;
  if (err instanceof z.ZodError) {
    const details = err.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    return new HttpError(400, "validation_error", "Request body is invalid", details);
  }
  if (err instanceof multer.MulterError) {
    const status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    return new HttpError(status, err.code.toLowerCase(), err.message);
  }
  // Errors from Express's own parsers (bad JSON, body too large) carry a 4xx status.
  if (err instanceof Error && "status" in err && typeof err.status === "number") {
    if (err.status >= 400 && err.status < 500) {
      return new HttpError(err.status, "bad_request", err.message);
    }
  }
  return undefined;
}

/** Logs server-side failures, and returns what the client may see. */
export function describeError(err: unknown) {
  const known = toHttpError(err);
  if (!known || known.status >= 500) console.error(err);
  // Unknown errors stay generic so internals never reach the client.
  const { status, code, message, details } =
    known ?? new HttpError(500, "internal_error", "Internal server error");
  return { status, body: { error: { code, message, details } } };
}

export const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const { status, body } = describeError(err);
  res.status(status).json(body);
};
