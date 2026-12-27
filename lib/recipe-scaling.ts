import { isIngredientHeading } from "./recipe-input";
import { displayAmount, getMeasureDisplay, parseIngredient, readIngredientAmounts } from "./shopping-list";

export const recipeScales = [
  { label: "½×", factor: 0.5 },
  { label: "1×", factor: 1 },
  { label: "1½×", factor: 1.5 },
  { label: "2×", factor: 2 },
  { label: "3×", factor: 3 },
] as const;

export type RecipeScale = (typeof recipeScales)[number]["factor"];

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a;
}

function scaleAmount(amount: { raw: string; value: number; divisor: number }, factor: RecipeScale) {
  const value = amount.value * factor;
  if (Number.isInteger(value)) return String(value);

  if (amount.raw.includes(".")) {
    const places = amount.raw.split(".")[1].length;
    return String(Number(value.toFixed(Math.min(places + 1, 100))));
  }

  // Each multiplier is a multiple of one half. Reduce before formatting
  // so even uncommon fractions such as 1/6 stay exact in the shopping list.
  const denominator = amount.divisor * 2;
  const numerator = Math.round(value * denominator);
  if (numerator % denominator === 0) return String(numerator / denominator);
  const divisor = gcd(numerator, denominator);
  const whole = Math.floor(numerator / denominator);
  const fraction = `${(numerator % denominator) / divisor}/${denominator / divisor}`;
  return whole ? `${whole} ${fraction}` : fraction;
}

export function scaleIngredient(line: string, factor: RecipeScale) {
  if (factor === 1 || isIngredientHeading(line)) return line;
  const prefix = line.match(/^\s*(?:optional:\s*)?/i)?.[0] ?? "";
  const text = line.slice(prefix.length).replace(/\s+/g, " ");
  const amounts = readIngredientAmounts(text);
  if (!amounts || !parseIngredient(line).quantityText) return line;

  const { first, separator, end } = amounts;
  const start = scaleAmount(first, factor);
  if (!end) return prefix + start + text.slice(first.raw.length);
  const length = first.raw.length + separator.length + end.raw.length;
  return prefix + start + separator + scaleAmount(end, factor) + text.slice(length);
}

export function ingredientRow(line: string) {
  const plain = { amount: "", unit: "", name: line };
  const text = line.trim().replace(/\s+/g, " ");
  const amounts = readIngredientAmounts(text);
  if (!amounts) return plain;
  const parsed = parseIngredient(text);
  if (!parsed.quantityText) return plain;

  const { first, separator, end } = amounts;
  const raw = first.raw + (end ? separator + end.raw : "");
  const remainder = text.slice(raw.length).trimStart();
  const unit = parsed.quantityText.slice(raw.length).trim();
  const show = (part: typeof first) => {
    // Shopping totals may be rounded to hundredths. Recipe amounts are exact.
    if (part.raw.includes(".")) return part.raw;
    return displayAmount(part.value, parsed.measureText, part.raw);
  };
  const amount = end ? show(first) + separator + show(end) : show(first);
  if (!remainder.startsWith(unit)) {
    return { amount, unit: "", name: remainder };
  }
  const name = remainder.slice(unit.length).trimStart();
  const single = !end && first.value <= 1;
  const fullUnit = getMeasureDisplay(parsed.measureText, 2);
  const label = unit === parsed.measureText || unit === fullUnit
    ? getMeasureDisplay(parsed.measureText, single ? 1 : 2)
    : unit;
  const ingredient = !unit && single ? name.replace(/^eggs\b/i, (word) => word.slice(0, -1)) : name;
  return { amount, unit: label, name: ingredient };
}
