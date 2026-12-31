import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Request, RequestHandler, Response } from "express";
import { HttpError } from "./errors.js";

const COOKIE = "admin_session";
const SESSION_MS = 8 * 60 * 60 * 1000;
const MAX_FAILURES = 5;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;

/** One shared password with in-memory sessions: enough for a local, single-user admin page. */
export class AdminAuth {
  readonly #sessions = new Map<string, number>(); // token -> expiry time
  #failures: number[] = [];

  constructor(private readonly password: string | undefined) {}

  readonly requireEnabled: RequestHandler = (_req, _res, next) => {
    if (!this.password) {
      throw new HttpError(
        503,
        "admin_disabled",
        "The admin panel is off. Set ADMIN_PASSWORD in backend/.env and restart the backend.",
      );
    }
    next();
  };

  readonly requireSession: RequestHandler = (req, _res, next) => {
    if (!this.isSignedIn(req)) throw new HttpError(401, "not_signed_in", "Sign in to continue");
    next();
  };

  isSignedIn(req: Request): boolean {
    const expiry = this.#sessions.get(readToken(req));
    return expiry !== undefined && expiry > Date.now();
  }

  signIn(res: Response, attempt: string): void {
    const now = Date.now();
    // Counted for everyone together: behind the dev proxy, all clients share one address.
    this.#failures = this.#failures.filter((time) => time > now - FAILURE_WINDOW_MS);
    if (this.#failures.length >= MAX_FAILURES) {
      throw new HttpError(429, "too_many_attempts", "Too many wrong passwords. Try again later.");
    }
    if (!this.password || !timingSafeEqual(digest(attempt), digest(this.password))) {
      this.#failures.push(now);
      throw new HttpError(401, "wrong_password", "Wrong password");
    }
    this.#failures = [];
    for (const [token, expiry] of this.#sessions) if (expiry <= now) this.#sessions.delete(token);
    const token = randomBytes(32).toString("base64url");
    this.#sessions.set(token, now + SESSION_MS);
    res.cookie(COOKIE, token, {
      httpOnly: true,
      sameSite: "strict",
      path: "/api/admin",
      maxAge: SESSION_MS,
    });
  }

  signOut(req: Request, res: Response): void {
    this.#sessions.delete(readToken(req));
    res.clearCookie(COOKIE, { httpOnly: true, sameSite: "strict", path: "/api/admin" });
  }
}

function readToken(req: Request): string {
  const match = new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`).exec(req.headers.cookie ?? "");
  return match?.[1] ?? "";
}

/** Hashing first gives both sides the same length, which timingSafeEqual needs. */
const digest = (value: string) => createHash("sha256").update(value).digest();
