import { expect, test } from "vitest";
import { compareFields } from "../src/ai/compareFields.js";
import { canonicalField, isDescriptiveField, sameValue } from "../src/ai/normalize.js";
import { severityOf } from "../src/ai/severity.js";
import { findText, verifyFact } from "../src/ai/verify.js";

test.each([
  ["50,00,000", "5000000"],
  ["50,00,000", "5,000,000"],
  ["Rs 50 lakh", "₹50,00,000/-"],
  ["Rs. 1.1 lakh", "110000"],
  ["5 crore", "50 million"],
  ["USD 50,000.00", "$50,000"],
  ["1 March 2026", "2026-03-01"],
  ["March 1st, 2026", "01/03/2026"],
  ["25-Dec-2026", "12/25/2026"],
  [" RAHUL  mehta ", "Rahul Mehta"],
  ["14 Nehru Road, Indore", "14 Nehru Road Indore."],
])("same value: %s = %s", (a, b) => {
  expect(sameValue(a, b)).toBe(true);
  expect(sameValue(b, a)).toBe(true);
});

test.each([
  ["Rahul Mehta", "Rahul Mehtaa"],
  ["MP-TRD-2021-4587", "MP-TRD-2021-4578"],
  ["Rs 50,000", "USD 50,000"],
  ["50,000", "500,000"],
  ["1 March 2026", "3 January 2026"],
  ["31/02/2026", "03/03/2026"],
  ["00123", "123"],
  ["A+", "A-"],
])("different value: %s vs %s", (a, b) => expect(sameValue(a, b)).toBe(false));

test("field names are matched across spelling and common synonyms", () => {
  expect(canonicalField("License_Number")).toBe("licence number");
  expect(canonicalField("Account Holder")).toBe("name");
  expect(canonicalField("Delivery terms")).toBe("delivery terms");
});

test("quotes match regardless of case, whitespace and typographic characters", () => {
  const text = "The  TOTAL\nvalue is “USD 50,000” – paid (in full).";
  expect(findText(text, 'total value is "usd 50,000" - paid (in full).')).toEqual({
    start: 5,
    end: text.length,
  });
  expect(findText("नाम: राहुल मेहता", "राहुल मेहता")).not.toBeNull();
  expect(findText("anything", "  ")).toBeNull();
});

test("quotes match whole words and numbers only", () => {
  expect(findText("Name: Rahul Mehtaa", "Rahul Mehta")).toBeNull();
  expect(findText("Total 1,50,000", "50,000")).toBeNull();
  expect(findText("Total 50,000", "50")).toBeNull();
  expect(findText("Total 50,000.", "50,000")).not.toBeNull();
});

test("a fact needs a real quote that contains its value", () => {
  const text = "Name: Rahul Mehtaa\nCity: Bhopal";
  const check = (value: string, quote: string) => verifyFact({ field: "name", value, quote }, text);
  expect(check("Rahul Mehtaa", "name:  rahul mehtaa")).toMatchObject({
    verified: true,
    position: { start: 0, end: 18 },
  });
  expect(check("Amit", "Name: Amit")).toMatchObject({ verified: false, position: null });
  expect(check("Rahul Mehta", "Name: Rahul Mehtaa").verified).toBe(false); // "corrected" typo
});

const fact = (field: string, value: string, verified = true) => ({
  field,
  value,
  quote: value,
  verified,
  position: null,
});

test("comparator flags fields only when two documents share no value", () => {
  const { table, mismatches } = compareFields([
    { docId: "a", name: "a.txt", facts: [fact("Date", "2026-01-01"), fact("Date", "2026-01-02"), fact("Owner", "X")] },
    { docId: "b", name: "b.txt", facts: [fact("date", "2 January 2026"), fact("Total", "100")] },
    { docId: "c", name: "c.txt", facts: [fact("total", "120"), fact("TOTAL", "120.00")] },
  ]);
  expect(table.map((row) => row.field)).toEqual(["date", "total", "owner"]);
  expect(mismatches).toMatchObject([
    {
      field: "total",
      description: "b.txt: 100; c.txt: 120",
      sources: ["b", "c"],
      evidence: [{ docId: "b" }, { docId: "c" }],
    },
  ]);
});

test.each([
  "Document Type", "document_type", "documentType", "DOC-TYPE", "Type of document",
  "Type of the Document", "Document Title", "form name", "Title",
])("descriptive field: %s", (field) => expect(isDescriptiveField(field)).toBe(true));

test.each([
  "Document Number", "document date", "account type", "licence type", "Job Title", "business name",
  "name", "loan type",
])("content field: %s", (field) => expect(isDescriptiveField(field)).toBe(false));

test("comparator does not report document type, but still reports real differences", () => {
  const { table, mismatches } = compareFields([
    {
      docId: "a",
      name: "a.txt",
      facts: [
        fact("Document Type", "LOAN APPLICATION"),
        fact("Document Number", "A-1"),
        fact("Account Type", "Savings"),
        fact("Annual Revenue", "Rs 50 lakh"),
        fact("Application Date", "05 October 2026"),
        fact("Name", "Rahul Mehta"),
      ],
    },
    {
      docId: "b",
      name: "b.txt",
      facts: [
        fact("document_type", "TRADE LICENCE"),
        fact("document number", "A-2"),
        fact("account type", "Current"),
        fact("annual revenue", "Rs 50,00,000"),
        fact("application date", "2026-10-05"),
        fact("name", "RAHUL MEHTA"),
      ],
    },
  ]);
  expect(mismatches.map((m) => m.field)).toEqual(["document number", "account type"]);
  expect(table.map((row) => row.field)).toContain("document type"); // still shown for reference
});

test("comparator ignores unverified facts", () => {
  const { table, mismatches } = compareFields([
    { docId: "a", name: "a", facts: [fact("total", "100")] },
    { docId: "b", name: "b", facts: [fact("total", "999", false)] },
  ]);
  expect(mismatches).toEqual([]);
  expect(table).toEqual([{ field: "total", values: [{ docId: "a", value: "100" }] }]);
});

test.each([
  ["fact", "name", ["A", "B"], "high"],
  ["fact", "licence number", ["1", "2"], "high"],
  ["fact", "deposit", ["Rs 500", "Rs 700"], "high"],
  ["fact", "address", ["Indore", "Bhopal"], "medium"],
  ["fact", "start date", ["1 May 2026", "2 May 2026"], "medium"],
  ["interpretation", "name", [], "low"],
] as const)("severity: %s %s", (kind, field, values, severity) => {
  expect(severityOf(kind, field, [...values])).toBe(severity);
});
