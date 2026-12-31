import { z } from "zod";

const text = z.string().trim().min(1);

// The schemas take the docId type as a parameter: the API gets a plain string (so its compiled
// schema can be reused across requests), while our own validation only accepts the real ids.

export const extractionSchema = <T extends z.ZodType<string>>(docId: T) =>
  z.object({
    docId,
    facts: z.array(
      z.object({
        field: text.describe("Short name of what is stated, e.g. 'total revenue'"),
        value: text.describe("The value as stated, with its unit or currency"),
        quote: text.describe("Exact words copied from the document that state this"),
      }),
    ),
  });

export const comparisonSchema = <T extends z.ZodType<string>>(docId: T) =>
  z.object({
    summary: text.describe("Direct response to the user's instruction"),
    comparisonTable: z.array(
      z.object({ field: text, values: z.array(z.object({ docId, value: text })).min(1) }),
    ),
    discrepancies: z.array(
      z.object({
        field: text,
        description: text,
        sources: z.array(docId).min(1),
        kind: z
          .enum(["fact", "interpretation"])
          .describe("'fact' if stated values conflict, 'interpretation' if it is a judgement"),
      }),
    ),
    missingInformation: z
      .array(z.object({ field: text, docId }))
      .describe("Fields that this document lacks although they are relevant"),
  });

export type Extraction = z.infer<ReturnType<typeof extractionSchema<z.ZodString>>>;
export type Comparison = z.infer<ReturnType<typeof comparisonSchema<z.ZodString>>>;
