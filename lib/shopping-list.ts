import type { ShoppingCategory } from "./shopping-list-categories";
import { shoppingLabel } from "./ingredient-label";
import { nextShoppingListTopOrder } from "./shopping-list-order";

export type QuantityEntry = {
  quantityOverride?: string;
  id: string;
  quantityText: string;
  amountValue: number | null;
  measureText: string;
  sourceRecipeId?: string;
  sourceRecipeTitle?: string;
};

export type ShoppingListRecord = {
  label: string;
  entries: QuantityEntry[];
  order: number;
  crossedOffAt?: number | null;
};

export type ShoppingListState = Record<string, ShoppingListRecord>;

export type ShoppingListItem = {
  category?: ShoppingCategory;
  id: string;
  storageKey: string;
  label: string;
  unitSummary: string;
  quantities: ReturnType<typeof shoppingQuantityParts>;
  occurrences: number;
  sources: string[];
  order: number;
  ownerId: string;
  ownerLabel: string;
  isSelf: boolean;
  crossedOffAt?: number | null;
};

export type IncomingIngredient = {
  value: string;
  quantityOverride?: string;
  recipeId?: string;
  recipeTitle?: string;
};

export type ParsedIngredient = {
  label: string;
  normalizedLabel: string;
  quantityText: string;
  amountValue: number | null;
  measureText: string;
};

type MeasureDefinition = {
  canonical: string;
  plural?: string;
  aliases: string[];
};

type MeasureInfo = {
  canonical: string;
  plural: string;
};

type MeasureConversion = {
  dimension: "volume" | "weight";
  baseUnits: number;
};

const MEASURE_DEFINITIONS: MeasureDefinition[] = [
  { canonical: "bag", aliases: ["bag", "bags"] },
  { canonical: "bottle", aliases: ["bottle", "bottles"] },
  { canonical: "bunch", plural: "bunches", aliases: ["bunch", "bunches"] },
  { canonical: "can", aliases: ["can", "cans"] },
  { canonical: "clove", plural: "cloves", aliases: ["clove", "cloves"] },
  { canonical: "cup", aliases: ["cup", "cups", "c"] },
  { canonical: "dash", plural: "dashes", aliases: ["dash", "dashes"] },
  { canonical: "ear", plural: "ears", aliases: ["ear", "ears"] },
  { canonical: "gallon", plural: "gallons", aliases: ["gallon", "gallons", "gal"] },
  { canonical: "fluid ounce", plural: "fluid ounces", aliases: ["fluid ounce", "fluid ounces", "fl oz", "floz", "fluid oz", "fl ounce", "fl ounces"] },
  { canonical: "gram", plural: "grams", aliases: ["gram", "grams", "g", "gm", "gms", "gramme", "grammes"] },
  { canonical: "handful", aliases: ["handful", "handfuls"] },
  { canonical: "head", aliases: ["head", "heads"] },
  { canonical: "kilogram", plural: "kilograms", aliases: ["kilogram", "kilograms", "kg", "kgs", "kilogramme", "kilogrammes"] },
  { canonical: "pound", plural: "pounds", aliases: ["pound", "pounds", "lb", "lbs"] },
  { canonical: "liter", plural: "liters", aliases: ["liter", "liters", "l", "litre", "litres", "ltr"] },
  {
    canonical: "milliliter",
    plural: "milliliters",
    aliases: ["milliliter", "milliliters", "ml", "millilitre", "millilitres", "mls"],
  },
  { canonical: "ounce", plural: "ounces", aliases: ["ounce", "ounces", "oz"] },
  { canonical: "package", aliases: ["package", "packages", "pkg", "pkgs"] },
  { canonical: "pack", aliases: ["pack", "packs"] },
  { canonical: "pinch", plural: "pinches", aliases: ["pinch", "pinches"] },
  { canonical: "pint", aliases: ["pint", "pints", "pt", "pts"] },
  { canonical: "quart", aliases: ["quart", "quarts", "qt", "qts"] },
  { canonical: "slice", aliases: ["slice", "slices"] },
  { canonical: "sprig", aliases: ["sprig", "sprigs"] },
  { canonical: "stick", aliases: ["stick", "sticks"] },
  {
    canonical: "tablespoon",
    plural: "tablespoons",
    aliases: ["tablespoon", "tablespoons", "tbsp", "tbsps", "tbs", "tbl", "tblsp"],
  },
  {
    canonical: "teaspoon",
    plural: "teaspoons",
    aliases: ["teaspoon", "teaspoons", "tsp", "tsps"],
  },
];

export const MEASURE_OPTIONS = MEASURE_DEFINITIONS.map(
  ({ canonical, plural }) => ({
    value: canonical,
    label: plural ?? `${canonical}s`,
  })
);

const MEASURE_LOOKUP: Record<string, MeasureInfo> = {};

const MEASURE_CONVERSIONS: Partial<Record<string, MeasureConversion>> = {
  gallon: { dimension: "volume", baseUnits: 3785.411784 },
  cup: { dimension: "volume", baseUnits: 236.5882365 },
  tablespoon: { dimension: "volume", baseUnits: 14.78676478125 },
  teaspoon: { dimension: "volume", baseUnits: 4.92892159375 },
  "fluid ounce": { dimension: "volume", baseUnits: 29.5735295625 },
  pint: { dimension: "volume", baseUnits: 473.176473 },
  quart: { dimension: "volume", baseUnits: 946.352946 },
  liter: { dimension: "volume", baseUnits: 1000 },
  milliliter: { dimension: "volume", baseUnits: 1 },
  gram: { dimension: "weight", baseUnits: 1 },
  kilogram: { dimension: "weight", baseUnits: 1000 },
  pound: { dimension: "weight", baseUnits: 453.59237 },
  ounce: { dimension: "weight", baseUnits: 28.349523125 },
};

const IRREGULAR_PLURALS: Record<string, string> = {
  men: "man",
  women: "woman",
  children: "child",
  teeth: "tooth",
  feet: "foot",
  geese: "goose",
  mice: "mouse",
  lice: "louse",
  knives: "knife",
  wives: "wife",
  lives: "life",
  leaves: "leaf",
  loaves: "loaf",
  halves: "half",
  wolves: "wolf",
  calves: "calf",
  shelves: "shelf",
  thieves: "thief",
  tomatoes: "tomato",
  potatoes: "potato",
  heroes: "hero",
  echoes: "echo",
  buffaloes: "buffalo",
  mosquitoes: "mosquito",
  indices: "index",
  matrices: "matrix",
  fungi: "fungus",
  cacti: "cactus",
  nuclei: "nucleus",
};

const UNCOUNTABLE_TOKENS = new Set([
  "fish",
  "sheep",
  "deer",
  "money",
  "rice",
  "bread",
  "water",
  "salt",
  "sugar",
  "flour",
]);

MEASURE_DEFINITIONS.forEach(({ canonical, plural, aliases }) => {
  const info: MeasureInfo = { canonical, plural: plural ?? `${canonical}s` };
  aliases.forEach((alias) => {
    MEASURE_LOOKUP[alias.toLowerCase()] = info;
  });
});

const UNICODE_FRACTIONS: Record<string, { value: number; divisor: number }> = {
  "¼": { value: 0.25, divisor: 4 },
  "½": { value: 0.5, divisor: 2 },
  "¾": { value: 0.75, divisor: 4 },
  "⅓": { value: 1 / 3, divisor: 3 },
  "⅔": { value: 2 / 3, divisor: 3 },
  "⅛": { value: 0.125, divisor: 8 },
  "⅜": { value: 0.375, divisor: 8 },
  "⅝": { value: 0.625, divisor: 8 },
  "⅞": { value: 0.875, divisor: 8 },
};

export const MEASURE_WORDS = new Set(Object.keys(MEASURE_LOOKUP));

export const normalizeLabel = (value: string) => {
  const collapsed = value.trim().toLowerCase();
  if (!collapsed) {
    return "";
  }
  const tokens = collapsed.split(/\s+/).map((token) => singularizeToken(token));
  return tokens.join(" ");
};

const fractionSymbol = `[${Object.keys(UNICODE_FRACTIONS).join("")}]`;
// Match mixed numbers before ranges so 1-1/2 remains one and a half.
const amountPattern = new RegExp(
  String.raw`^(?:(?:(\d+)[ -])?(\d+)[/⁄](\d+)|(\d*) ?(${fractionSymbol})|\d*\.\d+|\d+)`
);

function readAmount(text: string) {
  const match = text.match(amountPattern);
  if (!match) return null;
  const [raw, whole, numerator, denominator, integer, symbol] = match;
  const value = symbol
    ? Number(integer) + UNICODE_FRACTIONS[symbol].value
    : denominator
      ? Number(whole ?? 0) + Number(numerator) / Number(denominator)
      : Number(raw);
  const divisor = symbol ? UNICODE_FRACTIONS[symbol].divisor : Number(denominator ?? 1);
  return Number.isFinite(value) ? { raw, value, divisor } : null;
}

export function readIngredientAmounts(text: string) {
  const first = readAmount(text);
  if (!first) return null;
  const rest = text.slice(first.raw.length);
  const separator = rest.match(/^(?:\s*[-–—]\s*| to )/i)?.[0] ?? "";
  const end = separator && readAmount(rest.slice(separator.length));
  return { first, separator, end: end || null };
}

function readMeasure(text: string) {
  const raw = text.match(/^(?:(?:fl\.? ?|fluid )(?:oz|ounces?)|[a-z]+)\.?(?=\s|,|$)/i)?.[0];
  if (!raw) return null;
  const canonical = normalizeMeasureText(raw);
  return MEASURE_WORDS.has(canonical) ? { raw, canonical } : null;
}

const packageMeasures = new Set(["can", "bag", "bottle", "package", "pack"]);

// The package size is part of the shopping key. Use one spelling for each unit.
const packageUnits: Record<string, string> = {
  ounce: "oz", pound: "lb", gram: "g", kilogram: "kg",
  "fluid ounce": "fl oz", liter: "l", milliliter: "ml",
  gallon: "gal", tablespoon: "tbsp", teaspoon: "tsp",
};

function readPackage(text: string) {
  const match = text.match(/^\(([^()]+)\)\s*/);
  if (!match) return null;
  const container = readMeasure(text.slice(match[0].length));
  if (!container || !packageMeasures.has(container.canonical)) return null;
  const size = match[1].trim();
  const amount = readAmount(size);
  if (!amount) return null;
  const unit = size.slice(amount.raw.length).trim().replace(/^-/, "");
  const measure = readMeasure(unit);
  if (!measure || measure.raw !== unit || !MEASURE_CONVERSIONS[measure.canonical]) return null;
  return {
    container,
    suffix: ` (${amount.raw} ${packageUnits[measure.canonical] ?? measure.canonical})`,
    length: match[0].length + container.raw.length,
  };
}

export function parseIngredient(rawValue: string): ParsedIngredient {
  const trimmed = rawValue.trim().replace(/\s+/g, " ").replace(/^optional:\s*(.+)$/i, "$1 (optional)");
  const amounts = readIngredientAmounts(trimmed);
  const first = amounts?.first;
  let amountValue: number | null = first?.value ?? null;
  let quantityText = first?.raw ?? "";
  let measureText = "";
  let suffix = "";
  let rest = trimmed.slice(quantityText.length);

  if (amounts) {
    const { separator, end } = amounts;
    if (end) {
      quantityText += separator + end.raw;
      amountValue = null;
      rest = trimmed.slice(quantityText.length);
    }

    const tail = rest.trimStart();
    const pack = readPackage(tail);
    const measure = pack?.container ?? readMeasure(tail);
    if (measure) {
      quantityText += (pack || rest !== tail ? " " : "") + measure.raw;
      measureText = measure.canonical;
      suffix = pack?.suffix ?? "";
      rest = tail.slice(pack?.length ?? measure.raw.length).replace(/^,/, "");
    } else if (rest && rest === tail) {
      // An unknown attached suffix may be part of the name, as in 7Up.
      quantityText = "";
      amountValue = null;
      rest = trimmed;
    }
    rest = rest.trim().replace(/^of /i, "");
  }

  const labelRaw = rest || trimmed;
  const label = formatLabel(shoppingLabel(labelRaw)) + suffix;
  return {
    label,
    normalizedLabel: normalizeLabel(label),
    quantityText,
    amountValue,
    measureText,
  };
}

type QuantitySource = Pick<QuantityEntry, "quantityText" | "amountValue"> & {
  measureText: string | null;
  quantityOverride?: string | null;
};

function measureGroup(measure: string) {
  return MEASURE_CONVERSIONS[measure]?.dimension ?? `measure:${measure}`;
}

// Distinguish new per-measurement edits from old whole-item overrides even
// when the user enters identical text for two different measurements.
const scopedPrefix = "quantity-group:v1:";

export function storedQuantityOverride(quantity: string, group?: string) {
  const text = quantity.trim();
  if (!text) return undefined;
  return group && !group.startsWith("legacy:") ? scopedPrefix + text : text;
}

function overrideText(value: string) {
  return value.startsWith(scopedPrefix) ? value.slice(scopedPrefix.length) : value;
}

// Use recipe units for identity so conversions don't move the reset target.
// Local entry IDs differ from server IDs when offline additions are replayed.
export function quantityGroups<T extends QuantitySource>(entries: T[]) {
  const groups = new Map<string, T[]>();
  const sources = entries.map(entry => {
    if (entry.amountValue !== null) return measureGroup(normalizeMeasureText(entry.measureText ?? ""));
    const text = entry.quantityText.trim();
    return !text || text.toLowerCase() === "as listed" ? "unmeasured" : `text:${text}`;
  });
  // Older clients copied one whole-item edit across every measurement.
  // Count it once, and let reset recover all original measurements.
  const overrides = new Map<string, Set<string>>();
  entries.forEach(({ quantityOverride }, index) => {
    if (!quantityOverride || quantityOverride.startsWith(scopedPrefix)) return;
    const keys = overrides.get(quantityOverride) ?? new Set<string>();
    keys.add(sources[index]);
    overrides.set(quantityOverride, keys);
  });
  entries.forEach((entry, index) => {
    let key = sources[index];
    const override = entry.quantityOverride;
    if (override) {
      const keys = overrides.get(override);
      if (keys && keys.size > 1) {
        key = `legacy:${JSON.stringify([...keys].sort())}`;
      } else {
        const adjusted = splitShoppingQuantity(overrideText(override));
        if (adjusted.value === null || measureGroup(adjusted.unit) !== key) {
          key = `adjusted:${key}`;
        }
      }
    }
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  });
  return groups;
}

export function shoppingQuantityParts(entries: QuantityEntry[]) {
  return Array.from(quantityGroups(entries), ([group, sources]) => ({
    group, ...groupSummary(sources),
  }));
}

export function shoppingQuantity(entries: QuantityEntry[]) {
  const parts = shoppingQuantityParts(entries);
  const unitSummary = parts.map(part => part.unitSummary).join(" + ") || "—";
  return parts.some(part => part.originalSummary)
    ? { unitSummary, originalSummary: summarizeEntries(entries) }
    : { unitSummary };
}

// An override covers all entries present at edit time. Later additions
// still contribute to the total until the next edit or reset.
function groupSummary(entries: QuantityEntry[]) {
  const override = entries.find((entry) => entry.quantityOverride)?.quantityOverride;
  const original = summarizeEntries(entries);
  if (!override) return { unitSummary: original };

  const text = overrideText(override);
  const parsed = splitShoppingQuantity(text);
  const adjusted = {
    id: entries[0].id,
    quantityText: text,
    amountValue: parsed.value,
    measureText: parsed.unit,
  };
  return {
    originalSummary: original,
    unitSummary: summarizeEntries([
      adjusted,
      ...entries.filter((entry) => !entry.quantityOverride),
    ]),
  };
}

export function removeItemFromState(
  state: ShoppingListState,
  key: string,
  group?: string
): ShoppingListState {
  const record = state[key];
  if (!record) return state;
  if (group !== undefined) {
    const selected = quantityGroups(record.entries).get(group);
    if (!selected) return state;
    const removed = new Set(selected);
    const entries = record.entries.filter(entry => !removed.has(entry));
    if (entries.length) return { ...state, [key]: { ...record, entries } };
  }
  const next = { ...state };
  delete next[key];
  return next;
}

export function applyQuantityOverrideToState(
  state: ShoppingListState,
  key: string,
  quantity: string,
  group?: string
): ShoppingListState {
  const record = state[key];
  const quantityOverride = storedQuantityOverride(quantity, group);
  if (!record) return state;
  const targets = group === undefined ? record.entries : quantityGroups(record.entries).get(group);
  if (!targets || targets.every((entry) => entry.quantityOverride === quantityOverride)) {
    return state;
  }
  const selected = new Set(targets);
  return {
    ...state,
    [key]: {
      ...record,
      entries: record.entries.map(entry =>
        selected.has(entry) ? { ...entry, quantityOverride } : entry
      ),
    },
  };
}

export function summarizeEntries(entries: QuantityEntry[]): string {
  if (!entries.length) return "—";
  type NumericPart = {
    amounts: Map<string, number>;
    original: string;
    count: number;
  };
  const parts: (NumericPart | string)[] = [];
  const groups = new Map<string, NumericPart>();
  let hasUnmeasured = false;

  for (const entry of entries) {
    const original = entry.quantityText.trim();
    if (entry.amountValue === null) {
      // Each range is a separate contribution. Only collapse empty placeholders.
      if (!original || original.toLowerCase() === "as listed") {
        if (!hasUnmeasured) parts.push("As listed");
        hasUnmeasured = true;
      } else {
        parts.push(original);
      }
      continue;
    }

    const measure = normalizeMeasureText(entry.measureText);
    const key = measureGroup(measure);
    let part = groups.get(key);
    if (!part) {
      part = { amounts: new Map(), original, count: 0 };
      groups.set(key, part);
      parts.push(part);
    }
    part.amounts.set(measure, (part.amounts.get(measure) ?? 0) + entry.amountValue);
    part.count++;
  }

  return parts
    .map((part) => {
      if (typeof part === "string") return part;
      if (part.count === 1 && part.original) return part.original;
      return formatShoppingQuantity(part.amounts);
    })
    .join(" + ");
}

function convertibleTotal(summary: string) {
  let dimension: MeasureConversion["dimension"] | undefined;
  let total = 0;
  for (const part of summary.split("+")) {
    const { unit, value } = splitShoppingQuantity(part);
    const conversion = MEASURE_CONVERSIONS[unit];
    if (value === null || !conversion || (dimension && conversion.dimension !== dimension)) {
      return null;
    }
    dimension = conversion.dimension;
    total += value * conversion.baseUnits;
  }
  return { total, dimension };
}

// Unmeasured items can be assigned a first unit. Once set, keep changes
// within the same dimension. Counts such as cans have no equivalent units.
export function getEditableMeasureOptions(unit: string) {
  if (!unit) return MEASURE_OPTIONS;
  const group = measureGroup(normalizeMeasureText(unit));
  return MEASURE_OPTIONS.filter(option => measureGroup(option.value) === group);
}

export function getUnitChangeOptions(summary: string) {
  const { amount, unit, value } = splitShoppingQuantity(summary);
  if (!unit) return [];
  return getEditableMeasureOptions(unit)
    .filter(option => option.value !== unit)
    .map(option => ({
      value: option.value,
      summary: amount + " " + getMeasureDisplay(option.value, value ?? 2),
    }));
}

export function getConvertibleMeasureOptions(summary: string) {
  const result = convertibleTotal(summary);
  if (!result) return [];
  return MEASURE_OPTIONS.filter((option) => MEASURE_CONVERSIONS[option.value]?.dimension === result.dimension);
}

export function convertQuantitySummary(summary: string, targetMeasure: string) {
  const target = normalizeMeasureText(targetMeasure);
  const conversion = MEASURE_CONVERSIONS[target];
  const result = convertibleTotal(summary);
  if (!result || !conversion || result.dimension !== conversion.dimension) return null;
  return formatTotal(result.total / conversion.baseUnits, target);
}

function formatTotal(result: number, targetMeasure: string) {
  // Small conversions such as a teaspoon to gallons must not round to zero.
  if (result > 0 && result < 0.1) {
    const digits = Math.min(20, 2 - Math.floor(Math.log10(result)));
    return `${Number(result.toPrecision(3)).toFixed(digits).replace(/0+$/, "")} ${getMeasureDisplay(targetMeasure, result)}`;
  }
  return formatQuantity(Math.round((result + 1e-9) * 100) / 100, targetMeasure);
}

function formatShoppingQuantity(amounts: Map<string, number>) {
  const [[measure, amount]] = amounts;
  if (amounts.size === 1) return formatTotal(amount, measure);

  // Mixed units in a group are always convertible. Prefer a unit from the
  // recipes, keeping the US convention for mixed-system shopping totals.
  let total = 0;
  for (const [unit, value] of amounts) {
    total += value * MEASURE_CONVERSIONS[unit]!.baseUnits;
  }
  const target = [
    "gallon", "quart", "pint", "cup", "tablespoon", "teaspoon", "fluid ounce",
    "pound", "ounce", "kilogram", "liter",
  ].find((unit) => amounts.has(unit))!;
  const value = total / MEASURE_CONVERSIONS[target]!.baseUnits;
  const rounded = Number(value.toFixed(2));
  // Keep the smaller metric unit if rounding would discard part of the total.
  if ((target === "kilogram" || target === "liter") && Math.abs(value - rounded) > 1e-9) {
    return formatTotal(total, target === "kilogram" ? "gram" : "milliliter");
  }
  return formatTotal(value, target);
}

export function collectSourceTitles(
  entries: Array<{ sourceRecipeTitle?: string | null }>
): string[] {
  return Array.from(
    new Set(
      entries
        .map((entry) => entry.sourceRecipeTitle?.trim())
        .filter((title): title is string => Boolean(title))
    )
  );
}

export function normalizeMeasureText(value: string) {
  if (!value) return "";
  const trimmed = value.trim().toLowerCase().replace(/\./g, "");
  if (MEASURE_LOOKUP[trimmed]) return MEASURE_LOOKUP[trimmed].canonical;
  return trimmed
    .split(/\s+/)
    .map(
      (token) => MEASURE_LOOKUP[token.toLowerCase()]?.canonical ?? token.toLowerCase()
    )
    .join(" ")
    .trim();
}

export function getMeasureDisplay(value: string, quantity: number) {
  if (!value) return "";
  const info = MEASURE_LOOKUP[value.toLowerCase()];
  if (!info) {
    const needsPlural = Math.abs(quantity - 1) > 1e-9;
    if (!needsPlural) return value;
    return value.endsWith("s") ? value : `${value}s`;
  }
  const needsPlural = Math.abs(quantity - 1) > 1e-9;
  return needsPlural ? info.plural : info.canonical;
}

function formatLabel(value: string) {
  // Preserve parenthesized package units when an item is added back from its label.
  return value.replace(/\([^()]*\)|\S+/g, (word) => word[0].toUpperCase() + word.slice(1));
}

function singularizeToken(token: string) {
  if (!token) {
    return token;
  }
  if (!/^[a-z]+$/.test(token)) {
    return token;
  }
  if (UNCOUNTABLE_TOKENS.has(token)) {
    return token;
  }
  if (IRREGULAR_PLURALS[token]) {
    return IRREGULAR_PLURALS[token];
  }
  if (token.endsWith("ies") && token.length > 3) {
    return token.slice(0, -3) + "y";
  }
  if (token.endsWith("ves") && token.length > 3) {
    return token.slice(0, -3) + "f";
  }
  if (/(ches|shes|sses|xes|zes)$/.test(token) && token.length > 3) {
    return token.slice(0, -2);
  }
  if (token.endsWith("s") && !token.endsWith("ss") && token.length > 3) {
    return token.slice(0, -1);
  }
  return token;
}

export function formatQuantity(value: number, measureText: string) {
  const rounded = Number(value.toFixed(2));
  const base = Number.isInteger(rounded)
    ? String(rounded)
    : String(rounded).replace(/\.0+$/, "");
  if (!measureText) {
    return base;
  }
  const displayMeasure = getMeasureDisplay(measureText, rounded);
  return `${base} ${displayMeasure}`.trim();
}

const getNextOrderValue = (state: ShoppingListState) => {
  const orders = Object.values(state).map((record) => record.order ?? 0);
  return orders.length ? Math.max(...orders) : -1;
};

const getLowestOrderValue = (state: ShoppingListState) => {
  const orders = Object.values(state).map((record) => record.order ?? 0);
  return orders.length ? Math.min(...orders) : null;
};

export function addIngredientsToState(
  state: ShoppingListState,
  ingredients: IncomingIngredient[],
  createId: () => string,
  position: "start" | "end" = "start",
  restoreMeasurement = false
): ShoppingListState {
  if (!ingredients.length) {
    return state;
  }
  const next = { ...state };
  let orderCursor = getNextOrderValue(next);
  const lowestOrder = getLowestOrderValue(next);
  let prependCursor = nextShoppingListTopOrder(lowestOrder);
  let updated = false;
  ingredients.forEach(({ value, recipeId, recipeTitle, quantityOverride }) => {
    const parsed = parseIngredient(value);
    if (!parsed.label) return;
    const key = parsed.normalizedLabel || normalizeLabel(parsed.label);
    const entry: QuantityEntry = {
      id: createId(),
      quantityOverride,
      quantityText: parsed.quantityText,
      amountValue: parsed.amountValue,
      measureText: parsed.measureText,
      sourceRecipeId: recipeId,
      sourceRecipeTitle: recipeTitle,
    };
    const existing = next[key];
    if (existing) {
      // Undo must not replace other measurements on a completed item.
      const restart = existing.crossedOffAt != null && !restoreMeasurement;
      next[key] = {
        ...existing,
        label: parsed.label,
        entries: restart ? [entry] : [...existing.entries, entry],
        order: restart ? prependCursor-- : existing.order,
        crossedOffAt: restoreMeasurement ? existing.crossedOffAt : null,
      };
    } else {
      const assignedOrder =
        position === "start" ? prependCursor-- : (orderCursor += 1);
      next[key] = {
        label: parsed.label,
        entries: [entry],
        order: assignedOrder,
        crossedOffAt: null,
      };
    }
    updated = true;
  });
  return updated ? next : state;
}

export function setCrossedOffFlag(
  state: ShoppingListState,
  key: string,
  crossedOffAt: number | null
): ShoppingListState {
  const record = state[key];
  if (!record) {
    return state;
  }
  const normalizedValue =
    typeof crossedOffAt === "number" && Number.isFinite(crossedOffAt)
      ? crossedOffAt
      : null;
  if ((record.crossedOffAt ?? null) === normalizedValue) {
    return state;
  }
  return {
    ...state,
    [key]: {
      ...record,
      crossedOffAt: normalizedValue,
      order: normalizedValue === null && record.crossedOffAt != null
        ? nextShoppingListTopOrder(getLowestOrderValue(state))
        : record.order,
    },
  };
}

export function splitShoppingQuantity(summary: string) {
  const text = summary.trim().replace(/\s+/g, " ");
  const parsed = parseIngredient(text);
  if (
    !text ||
    parsed.quantityText !== text ||
    (parsed.measureText && !MEASURE_OPTIONS.some(({ value }) => value === parsed.measureText))
  ) {
    return { amount: text, unit: "", unitLabel: "", value: null };
  }
  // A range has no single numeric value, but its unit is still known.
  const amount = parsed.measureText
    ? text.replace(/\s*(?:(?:fl\.?|fluid) )?[a-z]+\.?$/i, "")
    : text;
  return {
    amount,
    unit: parsed.measureText,
    unitLabel: text.slice(amount.length).trim(),
    value: parsed.amountValue,
  };
}

const metricMeasures = new Set(["gram", "kilogram", "liter", "milliliter"]);

// Totals are rounded to hundredths. Match only a known fraction or its
// two-decimal representation, never the nearest fraction unconditionally.
function matchesDisplayValue(value: number, candidate: number) {
  return Math.abs(value - candidate) < 1e-9 ||
    value === Math.round(candidate * 100) / 100;
}

function kitchenFraction(value: number) {
  const whole = Math.floor(value);
  for (const [symbol, { value: fraction }] of Object.entries(UNICODE_FRACTIONS)) {
    if (matchesDisplayValue(value, whole + fraction)) {
      return (whole ? String(whole) : "") + symbol;
    }
  }
  return null;
}

export function displayAmount(value: number, unit: string, fallback: string) {
  if (metricMeasures.has(unit)) return fallback;
  return kitchenFraction(value) ?? fallback;
}

// Display only. Editors, conversions, storage and undo use the source summary.
export function displayShoppingQuantity(summary: string) {
  const { amount, unit, unitLabel, value } = splitShoppingQuantity(summary);
  let shown = amount;
  let label = unitLabel;
  if (value !== null) {
    shown = displayAmount(value, unit, amount);
    if (value < 1 && label.toLowerCase() === unit + "s" && kitchenFraction(value)) label = unit;
  } else if (unit && !metricMeasures.has(unit)) {
    const start = readAmount(amount);
    if (start) {
      const rest = amount.slice(start.raw.length);
      const separator = rest.match(/^(?:\s*[-–—]\s*| to )/i)?.[0];
      const end = separator && readAmount(rest.slice(separator.length));
      if (end) {
        shown = displayAmount(start.value, unit, start.raw) + separator +
          displayAmount(end.value, unit, end.raw);
      }
    }
  }
  return { amount: shown, unitLabel: label, summary: [shown, label].filter(Boolean).join(" ") };
}
