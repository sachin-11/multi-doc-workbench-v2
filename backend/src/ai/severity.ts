import { canonicalField, parseAmount } from "./normalize.js";

export type Severity = "high" | "medium" | "low";

// Who a document is about, what identifies it, and how much money is involved.
const KEY_FIELD =
  /\b(name|number|no|id|identifier|amount|value|revenue|income|salary|price|total|fee|rent|cost|balance|date of birth)\b/;

/** Set by rule, never by the LLM: anything the LLM adds is "low", however alarming it sounds. */
export function severityOf(
  kind: "fact" | "interpretation",
  field: string,
  values: string[],
): Severity {
  if (kind === "interpretation") return "low";
  const isMoney = values.some((value) => parseAmount(value)?.currency);
  return isMoney || KEY_FIELD.test(canonicalField(field)) ? "high" : "medium";
}
