/// <reference types="jest" />

import {
  addIngredientsToState,
  applyQuantityOverrideToState,
  shoppingQuantity,
  splitShoppingQuantity,
  setCrossedOffFlag,
  collectSourceTitles,
  convertQuantitySummary,
  formatQuantity,
  getConvertibleMeasureOptions,
  getMeasureDisplay,
  normalizeLabel,
  normalizeMeasureText,
  parseIngredient,
  summarizeEntries,
  type QuantityEntry,
} from "@/lib/shopping-list";

const buildEntry = (overrides: Partial<QuantityEntry>): QuantityEntry => ({
  id: overrides.id ?? `entry-${Math.random()}`,
  quantityText: overrides.quantityText ?? "",
  amountValue: overrides.amountValue ?? null,
  measureText: overrides.measureText ?? "",
  sourceRecipeId: overrides.sourceRecipeId,
  sourceRecipeTitle: overrides.sourceRecipeTitle,
});

describe("parseIngredient", () => {
  it("parses quantity, measure, and label", () => {
    const parsed = parseIngredient("2 1/2 cups of flour");
    expect(parsed).toEqual(
      expect.objectContaining({
        label: "Flour",
        normalizedLabel: "flour",
        quantityText: "2 1/2 cups",
        amountValue: 2.5,
        measureText: "cup",
      })
    );
  });

  it("returns empty fields for blank input", () => {
    const parsed = parseIngredient("   ");
    expect(parsed).toEqual({
      label: "",
      normalizedLabel: "",
      quantityText: "",
      amountValue: null,
      measureText: "",
    });
  });

  it.each([
    ["tbsp rice", "Tbsp Rice"],
    ["cup noodles", "Cup Noodles"],
    ["head cheese", "Head Cheese"],
    ["pound cake", "Pound Cake"],
    ["fl oz milk", "Fl Oz Milk"],
  ])("does not infer a quantity from %s", (input, label) => {
    expect(parseIngredient(input)).toEqual(expect.objectContaining({
      label, quantityText: "", amountValue: null, measureText: "",
    }));
  });

  it("still parses an explicitly numbered measure", () => {
    expect(parseIngredient("1 tbsp rice")).toEqual(expect.objectContaining({
      label: "Rice", quantityText: "1 tbsp", amountValue: 1, measureText: "tablespoon",
    }));
  });

  it("keeps unmeasured ingredients and standalone unit words as listed", () => {
    expect(parseIngredient("rice")).toEqual(expect.objectContaining({
      label: "Rice", quantityText: "", amountValue: null, measureText: "",
    }));
    expect(parseIngredient("cup")).toEqual(expect.objectContaining({
      label: "Cup", quantityText: "", amountValue: null, measureText: "",
    }));
    expect(parseIngredient("tbsp of")).toEqual(expect.objectContaining({
      amountValue: null, measureText: "",
    }));
  });

  it("parses fluid ounces as a volume unit", () => {
    expect(parseIngredient("8 fl oz milk")).toEqual(
      expect.objectContaining({
        label: "Milk",
        amountValue: 8,
        measureText: "fluid ounce",
      })
    );
  });
});

describe("summarizeEntries", () => {
  it("aggregates compatible measured entries", () => {
    const entries: QuantityEntry[] = [
      buildEntry({ amountValue: 1, measureText: "cup", quantityText: "1 cup" }),
      buildEntry({ amountValue: 2, measureText: "cups", quantityText: "2 cups" }),
    ];

    expect(summarizeEntries(entries)).toBe("3 cups");
  });

  it.each([
    ["1 tsp", "2 teaspoons", "3 teaspoons"],
    ["0.001 gallons", "0.001 gallons", "0.002 gallons"],
    ["1 oz", "15 ounces", "16 ounces"],
    ["4 fl oz", "4 fluid ounces", "8 fluid ounces"],
    ["500 ml", "500 milliliters", "1000 milliliters"],
    ["250 g", "1 kg", "1.25 kilograms"],
    ["1 liter", "5 ml", "1005 milliliters"],
    ["2 cans", "1 can", "3 cans"],
    ["1", "2", "3"],
  ])("sums %s and %s without unnecessary conversions", (first, second, expected) => {
    const entries = [first, second].map((text) => buildEntry(parseIngredient(text)));
    expect(summarizeEntries(entries)).toBe(expected);
    expect(summarizeEntries(entries.reverse())).toBe(expected);
  });

  it("preserves each uncertain quantity alongside totals and one unmeasured placeholder", () => {
    const range = buildEntry({ quantityText: "2–3 cups", measureText: "cup" });
    expect(summarizeEntries([
      range, buildEntry({}), buildEntry(parseIngredient("1 cup")),
      buildEntry({}), range, buildEntry(parseIngredient("2 cups")),
    ])).toBe("2–3 cups + As listed + 3 cups + 2–3 cups");
  });

  it("converts compatible volume measures into the first unit", () => {
    const entries: QuantityEntry[] = [
      buildEntry({
        amountValue: 0.25,
        measureText: "cup",
        quantityText: "1/4 cup",
      }),
      buildEntry({
        amountValue: 0.5,
        measureText: "cup",
        quantityText: "1/2 cup",
      }),
      buildEntry({
        amountValue: 1,
        measureText: "tablespoon",
        quantityText: "1 tbsp",
      }),
    ];

    expect(summarizeEntries(entries)).toBe("0.81 cups");
  });

  it("converts compatible measures when an As listed entry is present", () => {
    const entries: QuantityEntry[] = [
      buildEntry({ quantityText: "As listed" }),
      buildEntry({ amountValue: 0.25, measureText: "cup", quantityText: "1/4 cup" }),
      buildEntry({ amountValue: 0.5, measureText: "cup", quantityText: "1/2 cup" }),
      buildEntry({ amountValue: 1, measureText: "tablespoon", quantityText: "1 tbsp" }),
    ];

    expect(summarizeEntries(entries)).toBe("As listed + 0.81 cups");
  });

  it("keeps cups for larger totals of cups and tablespoons", () => {
    const entries: QuantityEntry[] = [
      buildEntry({ amountValue: 10, measureText: "cup", quantityText: "10 cups" }),
      buildEntry({ amountValue: 1, measureText: "tablespoon", quantityText: "1 tbsp" }),
    ];

    expect(summarizeEntries(entries)).toBe("10.06 cups");
  });

  it("uses gallons for large combined volume totals", () => {
    const entries: QuantityEntry[] = [
      buildEntry({ amountValue: 1, measureText: "gallon", quantityText: "1 gallon" }),
      buildEntry({ amountValue: 1, measureText: "pint", quantityText: "1 pint" }),
      buildEntry({ amountValue: 1, measureText: "cup", quantityText: "1 cup" }),
    ];

    expect(summarizeEntries(entries)).toBe("1.19 gallons");
  });

  it("keeps a single entry in its original unit", () => {
    const entries: QuantityEntry[] = [
      buildEntry({ amountValue: 4, measureText: "tablespoon", quantityText: "4 tbsp" }),
    ];

    expect(summarizeEntries(entries)).toBe("4 tbsp");
  });

  it("keeps tablespoons when the total reaches a quarter cup", () => {
    const entries: QuantityEntry[] = [
      buildEntry({ amountValue: 2, measureText: "tablespoon", quantityText: "2 tbsp" }),
      buildEntry({ amountValue: 2, measureText: "tablespoon", quantityText: "2 tbsp" }),
    ];

    expect(summarizeEntries(entries)).toBe("4 tablespoons");
  });

  it("converts fluid ounces with other volume units", () => {
    const entries: QuantityEntry[] = [
      buildEntry({ amountValue: 1, measureText: "cup", quantityText: "1 cup" }),
      buildEntry({ amountValue: 1, measureText: "fluid ounce", quantityText: "1 fl oz" }),
    ];

    expect(summarizeEntries(entries)).toBe("1.13 cups");
  });

  it("combines fluid ounces and spoon measures into one unit", () => {
    const entries: QuantityEntry[] = [
      buildEntry({ amountValue: 1, measureText: "tablespoon", quantityText: "1 tbsp" }),
      buildEntry({ amountValue: 1, measureText: "fluid ounce", quantityText: "1 fl oz" }),
    ];

    expect(summarizeEntries(entries)).toBe("3 tablespoons");
  });

  it("does not use fluid ounces as an intermediate spoon measure", () => {
    const entries: QuantityEntry[] = [
      buildEntry({ amountValue: 1, measureText: "cup", quantityText: "1 cup" }),
      buildEntry({ amountValue: 3, measureText: "tablespoon", quantityText: "3 tbsp" }),
      buildEntry({ amountValue: 1.5, measureText: "teaspoon", quantityText: "1 1/2 tsp" }),
    ];

    expect(summarizeEntries(entries)).toBe("1.22 cups");
  });

  it("combines metric volume amounts into a single shopping unit", () => {
    const entries: QuantityEntry[] = [
      buildEntry({ amountValue: 1, measureText: "liter", quantityText: "1 liter" }),
      buildEntry({ amountValue: 250, measureText: "milliliter", quantityText: "250 ml" }),
    ];

    expect(summarizeEntries(entries)).toBe("1.25 liters");
  });

  it("combines metric weight amounts into a single shopping unit", () => {
    const entries: QuantityEntry[] = [
      buildEntry({ amountValue: 500, measureText: "gram", quantityText: "500 g" }),
      buildEntry({ amountValue: 600, measureText: "gram", quantityText: "600 g" }),
    ];

    expect(summarizeEntries(entries)).toBe("1100 grams");
  });

  it("combines metric and US weight entries into a single shopping unit", () => {
    const entries: QuantityEntry[] = [
      buildEntry({ amountValue: 100, measureText: "gram", quantityText: "100 g" }),
      buildEntry({ amountValue: 1, measureText: "pound", quantityText: "1 lb" }),
    ];

    expect(summarizeEntries(entries)).toBe("1.22 pounds");
  });

  it("uses the same shopping unit for mixed weight entries regardless of order", () => {
    const entries: QuantityEntry[] = [
      buildEntry({ amountValue: 1, measureText: "pound", quantityText: "1 lb" }),
      buildEntry({ amountValue: 100, measureText: "gram", quantityText: "100 g" }),
    ];

    expect(summarizeEntries(entries)).toBe("1.22 pounds");
  });

  it("combines metric and US volume entries into a single shopping unit", () => {
    const entries: QuantityEntry[] = [
      buildEntry({ amountValue: 1, measureText: "cup", quantityText: "1 cup" }),
      buildEntry({ amountValue: 250, measureText: "milliliter", quantityText: "250 ml" }),
    ];

    expect(summarizeEntries(entries)).toBe("2.06 cups");
  });

  it("falls back to concatenating quantity text for mixed entries", () => {
    const entries: QuantityEntry[] = [
      buildEntry({ quantityText: "As listed" }),
      buildEntry({ amountValue: 0.5, measureText: "cup", quantityText: "1/2 cup" }),
    ];

    expect(summarizeEntries(entries)).toBe("As listed + 1/2 cup");
  });

  it("combines each measured dimension into one unit when both weight and volume are present", () => {
    const entries: QuantityEntry[] = [
      buildEntry({ amountValue: 100, measureText: "gram", quantityText: "100 g" }),
      buildEntry({ amountValue: 1, measureText: "pound", quantityText: "1 lb" }),
      buildEntry({ amountValue: 1, measureText: "cup", quantityText: "1 cup" }),
      buildEntry({ amountValue: 2, measureText: "tablespoon", quantityText: "2 tbsp" }),
    ];

    expect(summarizeEntries(entries)).toBe("1.22 pounds + 1.13 cups");
  });
});

describe("quantity conversion", () => {
  it("offers matching weight units and converts only when requested", () => {
    const options = getConvertibleMeasureOptions("100 g + 1 lb");
    expect(options.map((option) => option.value)).toContain("gram");
    expect(options.map((option) => option.value)).toContain("pound");
    expect(convertQuantitySummary("100 g + 1 lb", "gram")).toBe("553.59 grams");
  });

  it("offers matching volume units and converts spoon amounts to cups", () => {
    const options = getConvertibleMeasureOptions("1 cup + 1 tablespoon");
    expect(options.map((option) => option.value)).toContain("fluid ounce");
    expect(options.map((option) => option.value)).toContain("gallon");
    expect(options.map((option) => option.value)).toContain("quart");
    expect(convertQuantitySummary("1 cup + 1 tablespoon", "cup")).toBe("1.06 cups");
  });

  it.each(["2 cups or more", "2 cups + 1 lb", "1–2 cups"])(
    "does not convert a numeric prefix of %s",
    (summary) => {
      expect(getConvertibleMeasureOptions(summary)).toEqual([]);
      expect(convertQuantitySummary(summary, "cup")).toBeNull();
    }
  );

  it("does not offer conversion for unmeasured quantities", () => {
    expect(getConvertibleMeasureOptions("As listed + 2")).toEqual([]);
    expect(convertQuantitySummary("As listed + 2", "gram")).toBeNull();
  });
});

describe("collectSourceTitles", () => {
  it("returns unique non-empty titles", () => {
    const titles = collectSourceTitles([
      { sourceRecipeTitle: "Soup" },
      { sourceRecipeTitle: "  Soup  " },
      { sourceRecipeTitle: "Salad" },
      { sourceRecipeTitle: undefined },
    ]);

    expect(titles).toEqual(["Soup", "Salad"]);
  });
});

describe("normalizeMeasureText", () => {
  it("converts aliases to canonical measure names", () => {
    expect(normalizeMeasureText("Tablespoons")).toBe("tablespoon");
    expect(normalizeMeasureText("TBSP")).toBe("tablespoon");
    expect(normalizeMeasureText("ml")).toBe("milliliter");
    expect(normalizeMeasureText("fl oz")).toBe("fluid ounce");
  });
});

describe("getMeasureDisplay", () => {
  it("pluralizes canonical measures based on quantity", () => {
    expect(getMeasureDisplay("cup", 1)).toBe("cup");
    expect(getMeasureDisplay("cup", 2)).toBe("cups");
  });

  it("pluralizes unknown measures by appending 's'", () => {
    expect(getMeasureDisplay("pinchful", 2)).toBe("pinchfuls");
  });
});

describe("formatQuantity", () => {
  it("formats numeric quantities without trailing zeros", () => {
    expect(formatQuantity(2.5, "cup")).toBe("2.5 cups");
  });

  it("omits measure text when missing", () => {
    expect(formatQuantity(3, "")).toBe("3");
  });
});

describe("saved shopping list keys", () => {
  it.each(["Pound Cake", "Head Cheese", "5 Spice", "Cup Noodles"])(
    "preserves the complete name when normalizing %s",
    (label) => {
      const key = normalizeLabel(label);
      expect(normalizeLabel(key)).toBe(key);
      expect(key).toBe(label.toLowerCase().replace(/noodles$/, "noodle"));
    }
  );
});

describe("shopping list placement", () => {
  const makeId = () => "test-entry";
  const initial = () => {
    const state = addIngredientsToState({}, [{ value: "1 cup rice" }], makeId);
    return addIngredientsToState(state, [{ value: "2 carrots" }], makeId);
  };

  it("puts new items ahead of existing items and leaves duplicates in place", () => {
    const state = initial();
    expect(state.carrot.order).toBeLessThan(state.rice.order);
    const updated = addIngredientsToState(state, [{ value: "1 cup rice" }], makeId);
    expect(updated.rice.order).toBe(state.rice.order);
    expect(updated.rice.entries).toHaveLength(2);
  });

  it("moves an unchecked item to the top without changing its quantity", () => {
    const state = setCrossedOffFlag(initial(), "rice", 123);
    const restored = setCrossedOffFlag(state, "rice", null);
    expect(restored.rice.order).toBeLessThan(restored.carrot.order);
    expect(restored.rice.crossedOffAt).toBeNull();
    expect(restored.rice.entries).toEqual(state.rice.entries);
  });

  it("moves an item added again from completed to the top with its new quantity", () => {
    const state = setCrossedOffFlag(initial(), "rice", 123);
    const restored = addIngredientsToState(state, [{ value: "2 cups rice" }], makeId);
    expect(restored.rice.order).toBeLessThan(restored.carrot.order);
    expect(restored.rice.crossedOffAt).toBeNull();
    expect(restored.rice.entries).toHaveLength(1);
    expect(restored.rice.entries[0].amountValue).toBe(2);
  });
});

describe("shopping list quantity edits", () => {
  const butter = addIngredientsToState({}, [
    { value: "8 oz butter", recipeId: "cake" },
  ], () => "a");

  it("keeps the recipe through conversions, manual edits and a reload", () => {
    const converted = applyQuantityOverrideToState(butter, "butter", "0.5 pounds");
    const edited = applyQuantityOverrideToState(converted, "butter", "2 cups");
    expect(shoppingQuantity(edited.butter.entries)).toEqual({
      unitSummary: "2 cups", originalSummary: "8 oz",
    });
    const reset = applyQuantityOverrideToState(JSON.parse(JSON.stringify(edited)), "butter", "");
    expect(reset).toEqual(butter);
    expect(shoppingQuantity(reset.butter.entries)).toEqual({ unitSummary: "8 oz" });
  });

  it("counts a shared override once and includes later recipe additions", () => {
    const two = addIngredientsToState(butter, [{ value: "8 oz butter" }], () => "b");
    const edited = applyQuantityOverrideToState(two, "butter", "2 cups");
    const three = addIngredientsToState(edited, [{ value: "8 oz butter" }], () => "c");
    expect(shoppingQuantity(three.butter.entries)).toEqual({
      unitSummary: "2 cups + 8 oz", originalSummary: "24 ounces",
    });
    expect(applyQuantityOverrideToState(three, "butter", "").butter.entries).toHaveLength(3);
  });

  it("preserves the entire custom override when later quantities are added", () => {
    const edited = applyQuantityOverrideToState(butter, "butter", "2 cups + 8 oz");
    const updated = addIngredientsToState(edited, [{ value: "1 cup butter" }], () => "b");
    expect(shoppingQuantity(updated.butter.entries)).toEqual({
      unitSummary: "2 cups + 8 oz + 1 cup", originalSummary: "8 oz + 1 cup",
    });
  });

  it("splits fractions and multiword units without losing custom text", () => {
    expect(splitShoppingQuantity("1 1/2 fl oz")).toEqual({
      amount: "1 1/2", unit: "fluid ounce", unitLabel: "fl oz", value: 1.5,
    });
    expect(splitShoppingQuantity("2 cups + 8 oz").unit).toBe("");
    expect(splitShoppingQuantity("to taste").amount).toBe("to taste");
    expect(convertQuantitySummary("8 oz", "cup")).toBeNull();
    expect(convertQuantitySummary("1 tsp", "gallon")).toBe("0.0013 gallons");
    expect(convertQuantitySummary("8 oz", "pound")).toBe("0.5 pounds");
  });
});
