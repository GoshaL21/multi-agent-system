export const CATEGORIES = {
  food: { label: "Food", color: "#e07a5f" },
  transport: { label: "Transport", color: "#3d405b" },
  housing: { label: "Housing", color: "#81b29a" },
  fun: { label: "Fun", color: "#f2cc8f" },
  other: { label: "Other", color: "#999999" },
};

export type Category = keyof typeof CATEGORIES;

export const CATEGORY_KEYS = Object.keys(CATEGORIES) as Category[];

export function isCategory(value: unknown): value is Category {
  return typeof value === "string" && Object.hasOwn(CATEGORIES, value);
}
