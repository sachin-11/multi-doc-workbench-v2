import { z } from "zod";

const text = z.string().trim().min(1);

// The schemas take id types as parameters: the API gets plain strings (so its compiled schema can
// be reused across requests), while our own validation only accepts the ids of this request.

/** Pass 1 output. */
export const extractionSchema = <T extends z.ZodType<string>>(docId: T) =>
  z.object({
    docId,
    facts: z.array(
      z.object({
        field: text.describe("Short name of what is stated, e.g. 'annual revenue'"),
        value: text.describe("The value, copied exactly as it appears inside the quote"),
        quote: text.describe("Exact words copied from the document that state the value"),
      }),
    ),
  });

/** Pass 2 output. It has no way to report a fact mismatch: only code does that. */
export const reviewSchema = <T extends z.ZodType<string>, F extends z.ZodType<string>>(
  docId: T,
  factId: F,
) =>
  z.object({
    summary: text.describe("Direct response to the user's instruction"),
    interpretations: z.array(
      z.object({
        field: text,
        description: text,
        sources: z.array(docId).min(1),
        factIds: z.array(factId).describe("Ids of the facts this is based on"),
      }),
    ),
    missingInformation: z
      .array(z.object({ field: text, docId }))
      .describe("Fields that this document lacks although they are relevant"),
  });

export type Extraction = z.infer<ReturnType<typeof extractionSchema<z.ZodString>>>;
export type Fact = Extraction["facts"][number];
export type Review = z.infer<ReturnType<typeof reviewSchema<z.ZodString, z.ZodString>>>;
