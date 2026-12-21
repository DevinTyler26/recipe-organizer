import { nextShoppingListTopOrder } from "./shopping-list-order";

export type QuantityEntry = {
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
  id: string;
  storageKey: string;
  label: string;
  unitSummary: string;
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

function getMeasureSystem(measure: string): "metric" | "us" | "other" {
  if (["liter", "milliliter", "gram", "kilogram"].includes(measure)) return "metric";
  if (["cup", "tablespoon", "teaspoon", "fluid ounce", "pint", "quart", "pound", "ounce"].includes(measure)) return "us";
  return "other";
}

function getMeasureFamily(measure: string) {
  if (measure === "fluid ounce") return "fluid-ounce";
  return getMeasureSystem(measure);
}

const MEASURE_DEFINITIONS: MeasureDefinition[] = [
  { canonical: "bag", aliases: ["bag", "bags"] },
  { canonical: "bottle", aliases: ["bottle", "bottles"] },
  { canonical: "bunch", aliases: ["bunch", "bunches"] },
  { canonical: "can", aliases: ["can", "cans"] },
  { canonical: "clove", plural: "cloves", aliases: ["clove", "cloves"] },
  { canonical: "cup", aliases: ["cup", "cups"] },
  { canonical: "dash", aliases: ["dash", "dashes"] },
  { canonical: "ear", plural: "ears", aliases: ["ear", "ears"] },
  { canonical: "fluid ounce", plural: "fluid ounces", aliases: ["fluid ounce", "fluid ounces", "fl oz"] },
  { canonical: "gram", plural: "grams", aliases: ["gram", "grams", "g"] },
  { canonical: "handful", aliases: ["handful", "handfuls"] },
  { canonical: "head", aliases: ["head", "heads"] },
  { canonical: "kilogram", plural: "kilograms", aliases: ["kilogram", "kilograms", "kg"] },
  { canonical: "pound", plural: "pounds", aliases: ["pound", "pounds", "lb", "lbs"] },
  { canonical: "liter", plural: "liters", aliases: ["liter", "liters", "l"] },
  {
    canonical: "milliliter",
    plural: "milliliters",
    aliases: ["milliliter", "milliliters", "ml"],
  },
  { canonical: "ounce", plural: "ounces", aliases: ["ounce", "ounces", "oz"] },
  { canonical: "package", aliases: ["package", "packages"] },
  { canonical: "pack", aliases: ["pack", "packs"] },
  { canonical: "pinch", aliases: ["pinch", "pinches"] },
  { canonical: "pint", aliases: ["pint", "pints"] },
  { canonical: "quart", aliases: ["quart", "quarts"] },
  { canonical: "slice", aliases: ["slice", "slices"] },
  { canonical: "sprig", aliases: ["sprig", "sprigs"] },
  { canonical: "stick", aliases: ["stick", "sticks"] },
  {
    canonical: "tablespoon",
    plural: "tablespoons",
    aliases: ["tablespoon", "tablespoons", "tbsp", "tbsps"],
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

const ADAPTIVE_UNITS: Record<string, string[]> = {
  "us-volume": ["cup", "tablespoon", "teaspoon"],
  "metric-volume": ["liter", "milliliter"],
  "us-weight": ["pound", "ounce"],
  "metric-weight": ["kilogram", "gram"],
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

const UNICODE_FRACTIONS: Record<string, number> = {
  "¼": 0.25,
  "½": 0.5,
  "¾": 0.75,
  "⅓": 1 / 3,
  "⅔": 2 / 3,
  "⅛": 0.125,
  "⅜": 0.375,
  "⅝": 0.625,
  "⅞": 0.875,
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

export function parseIngredient(rawValue: string): ParsedIngredient {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return {
      label: "",
      normalizedLabel: "",
      quantityText: "",
      amountValue: null,
      measureText: "",
    };
  }

  const tokens = trimmed.split(/\s+/);
  const quantityTokens: string[] = [];
  let amountValue: number | null = null;
  let numericTokensConsumed = 0;

  while (tokens.length) {
    const numericValue = parseNumericToken(tokens[0]);
    if (numericValue === null) {
      break;
    }
    amountValue = (amountValue ?? 0) + numericValue;
    quantityTokens.push(tokens.shift()!);
    numericTokensConsumed += 1;
  }

  if (amountValue !== null) {
    while (tokens.length) {
      const lower = tokens[0].toLowerCase();
      if (lower === "fl" && tokens[1]?.toLowerCase() === "oz") {
        quantityTokens.push(tokens.shift()!, tokens.shift()!);
        continue;
      }
      if (lower === "fluid" && ["ounce", "ounces"].includes(tokens[1]?.toLowerCase() ?? "")) {
        quantityTokens.push(tokens.shift()!, tokens.shift()!);
        continue;
      }
      if (MEASURE_WORDS.has(lower)) {
        quantityTokens.push(tokens.shift()!);
        continue;
      }
      break;
    }

    while (tokens.length && tokens[0].toLowerCase() === "of") {
      tokens.shift();
    }
  }

  const labelRaw = tokens.join(" ").trim() || trimmed;
  const label = formatLabel(labelRaw);
  const quantityText = quantityTokens.join(" ").trim();
  const measureTextRaw = quantityTokens
    .slice(numericTokensConsumed)
    .join(" ")
    .trim();
  const measureText = normalizeMeasureText(measureTextRaw) || measureTextRaw;

  return {
    label,
    normalizedLabel: normalizeLabel(label),
    quantityText,
    amountValue,
    measureText,
  };
}

export function summarizeEntries(entries: QuantityEntry[]): string {
  if (!entries.length) return "—";
  if (entries.length === 1) {
    const [entry] = entries;
    if (entry.quantityText.trim()) return entry.quantityText;
    return entry.amountValue !== null
      ? formatQuantity(entry.amountValue, entry.measureText)
      : "As listed";
  }
  const measuredEntries = entries.filter((entry) => entry.amountValue !== null);
  const firstMeasure = normalizeMeasureText(
    measuredEntries[0]?.measureText || ""
  );
  const firstConversion = MEASURE_CONVERSIONS[firstMeasure];
  const canAggregate =
    measuredEntries.length === entries.length &&
    measuredEntries.every((entry) => {
      const measure = normalizeMeasureText(entry.measureText);
      if (measure === firstMeasure) return true;
      const conversion = MEASURE_CONVERSIONS[measure];
      const compatibleDimension = Boolean(
        firstConversion &&
          conversion &&
          conversion.dimension === firstConversion.dimension
      );
      return Boolean(
        compatibleDimension &&
          (firstConversion?.dimension === "weight" ||
            getMeasureFamily(measure) === getMeasureFamily(firstMeasure))
      );
    });

  if (canAggregate) {
    const totalInBaseUnits = measuredEntries.reduce((sum, entry) => {
      const measure = normalizeMeasureText(entry.measureText);
      const conversion = MEASURE_CONVERSIONS[measure];
      return (
        sum + (entry.amountValue ?? 0) * (conversion?.baseUnits ?? 1)
      );
    }, 0);
    if (firstConversion) {
      if (firstMeasure === "fluid ounce") {
        return formatQuantity(totalInBaseUnits / firstConversion.baseUnits, firstMeasure);
      }
      const preferredMeasure = firstConversion.dimension === "weight"
        ? measuredEntries.find((entry) => ["gram", "kilogram"].includes(normalizeMeasureText(entry.measureText)))?.measureText ?? firstMeasure
        : firstMeasure;
      return formatAdaptiveQuantity(totalInBaseUnits, firstConversion.dimension, normalizeMeasureText(preferredMeasure));
    }
    return formatQuantity(totalInBaseUnits, firstMeasure);
  }

  type SummaryPart = {
    order: number;
    key: string;
    measure: string;
    totalInBaseUnits: number;
    entryCount: number;
    originalQuantityText?: string;
    text?: string;
  };
  const parts: SummaryPart[] = [];
  const numericParts = new Map<string, SummaryPart>();
  const seenText = new Set<string>();

  entries.forEach((entry, order) => {
    if (entry.amountValue !== null) {
      const measure = normalizeMeasureText(entry.measureText);
      const conversion = MEASURE_CONVERSIONS[measure];
      const key = conversion
        ? `dimension:${conversion.dimension}:${getMeasureFamily(measure)}`
        : `measure:${measure}`;
      let part = numericParts.get(key);
      if (!part) {
        part = {
          order,
          key,
          measure,
          totalInBaseUnits: 0,
          entryCount: 0,
          originalQuantityText: entry.quantityText,
        };
        numericParts.set(key, part);
        parts.push(part);
      }
      part.totalInBaseUnits +=
        entry.amountValue * (conversion?.baseUnits ?? 1);
      if (conversion?.dimension === "weight" && ["gram", "kilogram"].includes(measure)) {
        part.measure = measure;
      }
      part.entryCount += 1;
      return;
    }

    const text = entry.quantityText || "As listed";
    const normalizedText = text.trim().toLowerCase();
    if (seenText.has(normalizedText)) {
      return;
    }
    seenText.add(normalizedText);
    parts.push({
      order,
      key: `text:${normalizedText}`,
      measure: "",
      totalInBaseUnits: 0,
      entryCount: 0,
      text,
    });
  });

  return parts
    .sort((a, b) => a.order - b.order)
    .map((part) => {
      if (part.text !== undefined) return part.text;
      if (part.entryCount === 1 && part.originalQuantityText) {
        return part.originalQuantityText;
      }
      const conversion = MEASURE_CONVERSIONS[part.measure];
      return conversion
        ? formatAdaptiveQuantity(part.totalInBaseUnits, conversion.dimension, part.measure)
        : formatQuantity(part.totalInBaseUnits, part.measure);
    })
    .join(" + ");
}

export function getConvertibleMeasureOptions(summary: string) {
  const parts = summary.split("+").map((part) => parseIngredient(part.trim()));
  if (!parts.length || parts.some((part) => part.amountValue === null)) return [];
  const conversions = parts.map((part) => MEASURE_CONVERSIONS[normalizeMeasureText(part.measureText)]);
  const dimension = conversions[0]?.dimension;
  if (!dimension || conversions.some((conversion) => conversion?.dimension !== dimension)) return [];
  return MEASURE_OPTIONS.filter((option) => MEASURE_CONVERSIONS[option.value]?.dimension === dimension);
}

export function convertQuantitySummary(summary: string, targetMeasure: string) {
  const targetConversion = MEASURE_CONVERSIONS[normalizeMeasureText(targetMeasure)];
  if (!targetConversion) return null;
  const parts = summary.split("+").map((part) => parseIngredient(part.trim()));
  if (!parts.length) return null;
  let totalInBaseUnits = 0;
  for (const part of parts) {
    const conversion = MEASURE_CONVERSIONS[normalizeMeasureText(part.measureText)];
    if (part.amountValue === null || !conversion || conversion.dimension !== targetConversion.dimension) {
      return null;
    }
    totalInBaseUnits += part.amountValue * conversion.baseUnits;
  }
  return formatQuantity(totalInBaseUnits / targetConversion.baseUnits, normalizeMeasureText(targetMeasure));
}

function formatAdaptiveQuantity(totalInBaseUnits: number, dimension: MeasureConversion["dimension"], preferredMeasure: string) {
  if (preferredMeasure === "fluid ounce") {
    return formatQuantity(totalInBaseUnits / MEASURE_CONVERSIONS[preferredMeasure]!.baseUnits, preferredMeasure);
  }
  const system = dimension === "volume"
    ? ["liter", "milliliter"].includes(preferredMeasure) ? "metric-volume" : "us-volume"
    : ["gram", "kilogram"].includes(preferredMeasure) ? "metric-weight" : "us-weight";
  const units = ADAPTIVE_UNITS[system]
    .map((measure) => ({ measure, conversion: MEASURE_CONVERSIONS[measure]! }))
    .filter(({ conversion }) => conversion.dimension === dimension);
  let remainder = totalInBaseUnits;
  const result: string[] = [];

  if (system === "us-volume") {
    const quartSize = MEASURE_CONVERSIONS.quart!.baseUnits;
    const quartCount = totalInBaseUnits / quartSize;
    if (Math.abs(quartCount - Math.round(quartCount)) < 1e-9 && quartCount >= 1) {
      return formatQuantity(Math.round(quartCount), "quart");
    }
  }

  if (system === "us-volume") {
    const cupSize = MEASURE_CONVERSIONS.cup!.baseUnits;
    if (totalInBaseUnits < cupSize) {
      const cupAmount = totalInBaseUnits / cupSize;
      const cupFraction = formatFraction(cupAmount);
      if (cupFraction) return `${cupFraction} cup`;
    }
    const cupCount = Math.floor(totalInBaseUnits / cupSize + 1e-9);
    const cupRemainder = (totalInBaseUnits - cupCount * cupSize) / cupSize;
    if (cupCount > 0 && cupRemainder >= 1 / 8) {
      const remainderFraction = formatFraction(cupRemainder);
      if (remainderFraction) {
        const combined = `${cupCount} ${remainderFraction}`;
        return `${combined} ${cupCount === 1 && cupRemainder === 0 ? "cup" : "cups"}`;
      }
    }
  }

  units.forEach(({ measure, conversion }, index) => {
    const nextConversion = units[index + 1]?.conversion;
    const amount = remainder / conversion.baseUnits;
    if (index === units.length - 1) {
      if (amount > 1e-9) {
        result.push(formatQuantity(Number(amount.toFixed(2)), measure));
      }
      remainder = 0;
      return;
    }
    const whole = Math.floor(amount + 1e-9);
    if (whole > 0) {
      result.push(formatQuantity(whole, measure));
      remainder -= whole * conversion.baseUnits;
    }
    if (nextConversion && remainder < nextConversion.baseUnits * 1e-9) {
      remainder = 0;
    }
  });

  if (remainder > 1e-7) {
    const smallest = units[units.length - 1];
    if (smallest) {
      result.push(formatQuantity(remainder / smallest.conversion.baseUnits, smallest.measure));
    }
  }
  return result.join(" + ") || formatQuantity(0, units[0]?.measure ?? "");
}

function formatFraction(value: number) {
  const whole = Math.floor(value + 1e-9);
  const fraction = value - whole;
  const fractions: Array<[number, string]> = [
    [1 / 2, "1/2"], [1 / 3, "1/3"], [2 / 3, "2/3"],
    [1 / 4, "1/4"], [3 / 4, "3/4"], [1 / 8, "1/8"], [3 / 8, "3/8"],
    [5 / 8, "5/8"], [7 / 8, "7/8"], [1 / 16, "1/16"], [3 / 16, "3/16"],
    [5 / 16, "5/16"], [7 / 16, "7/16"], [9 / 16, "9/16"], [11 / 16, "11/16"],
    [13 / 16, "13/16"], [15 / 16, "15/16"],
  ];
  const match = fractions.find(([decimal]) => Math.abs(fraction - decimal) < 1e-7);
  if (!match) return null;
  return `${whole ? `${whole} ` : ""}${match[1]}`;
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
  const trimmed = value.trim().toLowerCase();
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
  return value
    .split(/\s+/)
    .map((segment) =>
      segment ? segment[0].toUpperCase() + segment.slice(1) : ""
    )
    .join(" ")
    .trim();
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

function parseNumericToken(token: string): number | null {
  if (UNICODE_FRACTIONS[token]) {
    return UNICODE_FRACTIONS[token];
  }
  if (/^\d+$/.test(token)) {
    return Number(token);
  }
  if (/^\d+\.\d+$/.test(token)) {
    return Number(token);
  }
  if (/^\d+\/\d+$/.test(token)) {
    const [numerator, denominator] = token.split("/").map(Number);
    if (!denominator) return null;
    return numerator / denominator;
  }
  return null;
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
  position: "start" | "end" = "start"
): ShoppingListState {
  if (!ingredients.length) {
    return state;
  }
  const next = { ...state };
  let orderCursor = getNextOrderValue(next);
  const lowestOrder = getLowestOrderValue(next);
  let prependCursor = nextShoppingListTopOrder(lowestOrder);
  let updated = false;
  ingredients.forEach(({ value, recipeId, recipeTitle }) => {
    const parsed = parseIngredient(value);
    if (!parsed.label) return;
    const key = parsed.normalizedLabel || normalizeLabel(parsed.label);
    const entry: QuantityEntry = {
      id: createId(),
      quantityText: parsed.quantityText,
      amountValue: parsed.amountValue,
      measureText: parsed.measureText,
      sourceRecipeId: recipeId,
      sourceRecipeTitle: recipeTitle,
    };
    const existing = next[key];
    if (existing) {
      const entries =
        existing.crossedOffAt != null
          ? [entry]
          : [...existing.entries, entry];
      next[key] = {
        ...existing,
        label: parsed.label,
        entries,
        order: existing.crossedOffAt != null ? prependCursor-- : existing.order,
        crossedOffAt: null,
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
