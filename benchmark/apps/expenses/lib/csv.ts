import { type ExpenseInput, validateExpense } from "./validate";

// CSV import: one expense per line, "date,description,amount,category".
// A header line starting with "date," and blank lines are skipped. Fields may be
// quoted ("Pizza, large"), with "" for a quote inside a quoted field.
export type LineError = { line: number; error: string };

export class CsvError extends Error {}

export function splitFields(raw: string): string[] {
  const fields: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quoted) {
      if (ch === '"' && raw[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === "") {
      quoted = true;
    } else if (ch === ",") {
      fields.push(field);
      field = "";
    } else {
      field += ch;
    }
  }
  if (quoted) {
    throw new CsvError("unterminated quoted field");
  }
  fields.push(field);
  return fields;
}

export function parseCsv(text: string): { rows: ExpenseInput[]; errors: LineError[] } {
  const rows: ExpenseInput[] = [];
  const errors: LineError[] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = index + 1;
    if (raw.trim() === "" || (index === 0 && raw.toLowerCase().startsWith("date,"))) {
      return;
    }
    try {
      const fields = splitFields(raw);
      if (fields.length !== 4) {
        throw new CsvError(`expected 4 fields, found ${fields.length}`);
      }
      const [date, description, amount, category] = fields;
      const result = validateExpense({ date, description, amount, category: category.trim() });
      if (!result.ok) {
        errors.push({ line, error: result.error });
        return;
      }
      rows.push(result.value);
    } catch (e) {
      if (!(e instanceof CsvError)) {
        throw e;
      }
      errors.push({ line, error: e.message });
    }
  });
  return { rows, errors };
}
