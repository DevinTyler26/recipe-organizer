/// <reference types="jest" />

import {
  addIngredientsToState,
  parseIngredient,
  splitShoppingQuantity,
  summarizeEntries,
} from "@/lib/shopping-list";

describe("ingredient quantities", () => {
  it.each([
    ["400g", 400, "gram"],
    ["1.5kg", 1.5, "kilogram"],
    [".5 litres", 0.5, "liter"],
    ["250 millilitres", 250, "milliliter"],
    ["2 Tbs.", 2, "tablespoon"],
    ["1-1/2 tsp.", 1.5, "teaspoon"],
    ["1½cups", 1.5, "cup"],
    ["2 ¼ c.", 2.25, "cup"],
    ["1/2lb.", 0.5, "pound"],
    ["⅔ fl. oz.", 2 / 3, "fluid ounce"],
  ] as const)("reads %s without losing the original quantity", (quantityText, amountValue, measureText) => {
    expect(parseIngredient(`${quantityText} of sugar`)).toMatchObject({
      label: "Sugar", quantityText, amountValue, measureText,
    });
  });

  it.each([
    ["1-2", ""],
    ["2 – 3 tbsp.", "tablespoon"],
    ["1/2 to 3/4 cup", "cup"],
    ["100–200g", "gram"],
    ["1½–2 cups", "cup"],
  ])("preserves %s without assuming a single value", (quantityText, measureText) => {
    expect(parseIngredient(`${quantityText} sugar`)).toMatchObject({
      label: "Sugar", quantityText, amountValue: null, measureText,
    });
    expect(splitShoppingQuantity(quantityText).value).toBeNull();
  });

  it("splits attached units for quantity edits", () => {
    expect(splitShoppingQuantity("1½fl. oz.")).toEqual({
      amount: "1½", unit: "fluid ounce", unitLabel: "fl. oz.", value: 1.5,
    });
  });

  it.each(["7Up", "1/0 cup sugar", "1/2/3 cup sugar"])("does not infer an amount from %s", (input) => {
    expect(parseIngredient(input)).toMatchObject({ quantityText: "", amountValue: null });
  });

  it("keeps package counts separate from their sizes", () => {
    expect(parseIngredient("2 (14 oz) cans of tomatoes")).toMatchObject({
      label: "Tomatoes (14 oz)", quantityText: "2 cans", measureText: "can", amountValue: 2,
    });
    expect(parseIngredient("3 (400g) cans chickpeas")).toMatchObject({
      label: "Chickpeas (400 g)", quantityText: "3 cans", measureText: "can", amountValue: 3,
    });
  });

  it.each([
    "2 (14 oz) cans tomatoes",
    "Optional: 2 onions",
    "3 (400g) cans chickpeas, optional",
  ])("round-trips %s through undo", (input) => {
    const parsed = parseIngredient(input);
    expect(parseIngredient(`${parsed.quantityText} ${parsed.label}`)).toEqual(parsed);
  });

  it("only adds counts for the same package size", () => {
    const state = addIngredientsToState({}, [
      { value: "2 (14 oz) cans tomatoes" },
      { value: "1 (14oz.) can tomatoes" },
      { value: "2 (14 ounces) cans tomatoes" },
      { value: "1 (28 oz) can tomatoes" },
      { value: "3 cans tomatoes" },
    ], () => "entry");
    expect(Object.keys(state)).toHaveLength(3);
    const small = state[parseIngredient("1 (14 oz) can tomatoes").normalizedLabel];
    expect(summarizeEntries(small.entries)).toBe("5 cans");
  });
});
