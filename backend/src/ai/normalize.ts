/** Preferred field names. Pass 1 is told to use them, so that documents line up. */
const FIELD_ALIASES: Record<string, readonly string[]> = {
  name: ["applicant", "applicant name", "account holder", "account holder name", "full name", "licence holder", "licence holder name", "licensee", "licensee name"],
  "business name": ["company name", "firm name", "trade name"],
  address: ["full address"],
  "licence number": ["licence no", "trade licence number", "trade licence no"],
  "annual revenue": ["revenue", "annual turnover", "turnover", "yearly revenue"],
  "loan amount": ["loan amount requested", "requested loan amount", "loan requested"],
  "application date": ["date of application"],
  "issue date": ["date of issue"],
  "expiry date": ["valid until", "valid till", "date of expiry", "expiration date"],
  "contract value": ["total contract value"],
  "start date": ["commencement date"],
  "date of birth": ["dob", "birth date"],
};
export const PREFERRED_FIELDS = Object.keys(FIELD_ALIASES);

const CANONICAL = new Map(
  Object.entries(FIELD_ALIASES).flatMap(([name, aliases]) => aliases.map((a) => [a, name] as const)),
);

export function canonicalField(field: string): string {
  const cleaned = field
    .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2") // documentType -> document Type
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .replace(/\blicense\b/g, "licence")
    .trim();
  return CANONICAL.get(cleaned) ?? (cleaned || field.trim());
}

// Whole names only, so that fields such as "document number", "account type" or "job title" still
// count as content.
const DESCRIPTIVE_FIELD =
  /^(?:(?:document|doc|form|file) (?:type|title|name|kind|category|heading|format)|(?:type|title|name|kind|category|heading|format) of (?:the )?(?:document|doc|form|file)|title|heading)$/;

/**
 * Whether a field says what a document is (its type or title) rather than what it states.
 * Documents are expected to differ in these, so a difference is not a contradiction.
 */
export function isDescriptiveField(field: string): boolean {
  return DESCRIPTIVE_FIELD.test(canonicalField(field));
}

/** Whether two stated values mean the same thing once formatting is ignored. */
export function sameValue(a: string, b: string): boolean {
  const dateA = parseDate(a);
  const dateB = parseDate(b);
  if (dateA && dateB) return dateA === dateB;
  const numberA = parseAmount(a);
  const numberB = parseAmount(b);
  if (numberA && numberB) {
    // A missing currency is compatible with any; two different ones are not.
    const { currency: ca, amount: x } = numberA;
    const { currency: cb, amount: y } = numberB;
    return x === y && (!ca || !cb || ca === cb);
  }
  return normalizeText(a) === normalizeText(b);
}

function normalizeText(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[.,;]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

/** Returns an ISO date. Ambiguous numeric dates are read day first, as in India. */
export function parseDate(value: string): string | undefined {
  const text = value
    .toLowerCase()
    .replace(/(\d)(st|nd|rd|th)\b/g, "$1")
    .replace(/[\s,]+/g, " ")
    .trim();
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text);
  if (match) return toIso(+match[1]!, +match[2]!, +match[3]!);
  match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(text);
  if (match) {
    const [first, second, year] = [+match[1]!, +match[2]!, +match[3]!];
    return second > 12 ? toIso(year, first, second) : toIso(year, second, first);
  }
  match = /^(\d{1,2})[-/. ]([a-z]{3,9})\.?[-/. ](\d{4})$/.exec(text);
  if (match) return toIso(+match[3]!, monthNumber(match[2]!), +match[1]!);
  match = /^([a-z]{3,9})\.? (\d{1,2}) (\d{4})$/.exec(text);
  if (match) return toIso(+match[3]!, monthNumber(match[1]!), +match[2]!);
  return undefined;
}

function monthNumber(word: string): number {
  return MONTHS.findIndex((month) => month.startsWith(word)) + 1;
}

function toIso(year: number, month: number, day: number): string | undefined {
  const date = new Date(Date.UTC(year, month - 1, day));
  const valid = date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return valid ? date.toISOString().slice(0, 10) : undefined;
}

const CURRENCIES: Record<string, string> = {
  "₹": "INR", rs: "INR", "rs.": "INR", inr: "INR", rupees: "INR",
  $: "USD", us$: "USD", usd: "USD", "€": "EUR", eur: "EUR", "£": "GBP", gbp: "GBP",
};
const MULTIPLIERS: Record<string, number> = {
  thousand: 1e3, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5,
  million: 1e6, crore: 1e7, crores: 1e7, cr: 1e7, billion: 1e9,
};
const AMOUNT =
  /^(₹|rs\.?|inr|us\$|\$|usd|€|eur|£|gbp)?\s*(-?(?:\d+|\d{1,3}(?:,\d{2,3})*,\d{3})(?:\.\d+)?)\s*(?:\/-)?\s*(thousand|lakhs?|lacs?|million|crores?|cr|billion)?\s*(rupees|inr|usd|eur|gbp)?$/;

/** Reads "50,00,000", "5,000,000", "Rs 50 lakh" and similar. */
export function parseAmount(value: string): { amount: number; currency?: string } | undefined {
  const match = AMOUNT.exec(value.trim().toLowerCase());
  if (!match) return undefined;
  const [, prefix, digits, unit, suffix] = match;
  // Long digit strings and those with a leading zero are identifiers, not quantities.
  if (/^0\d/.test(digits!) || digits!.replace(/\D/g, "").length > 15) return undefined;
  const amount = Number(digits!.replaceAll(",", "")) * (unit ? MULTIPLIERS[unit]! : 1);
  const currency = CURRENCIES[prefix ?? suffix ?? ""];
  return { amount: Math.round(amount * 100) / 100, ...(currency && { currency }) };
}
