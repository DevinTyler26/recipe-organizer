import {
  convertQuantitySummary, getConvertibleMeasureOptions, getUnitChangeOptions, getEditableMeasureOptions,
  addIngredientsToState,
  applyQuantityOverrideToState,
  shoppingQuantityParts,
  removeItemFromState,
  setCrossedOffFlag,
  type ShoppingListState,
} from "@/lib/shopping-list";

let id = 0;
const add = (state: ShoppingListState, ...values: string[]) =>
  addIngredientsToState(state, values.map(value => ({ value })), () => String(++id));
const parts = (state: ShoppingListState) => shoppingQuantityParts(state.flour.entries);
const edit = (state: ShoppingListState, group: string, amount: string) =>
  applyQuantityOverrideToState(state, "flour", amount, group);
const original = add({}, "100g flour", "1 cup flour", "200 g flour", "2 cups flour");

it("edits, converts and resets compatible totals independently after reload", () => {
  expect(parts(original)).toEqual([
    { group: "weight", unitSummary: "300 grams" },
    { group: "volume", unitSummary: "3 cups" },
  ]);
  const both = edit(edit(original, "weight", "400 grams"), "volume", "1.5 pints");
  const reloaded = JSON.parse(JSON.stringify(both));
  expect(parts(reloaded)).toEqual([
    { group: "weight", unitSummary: "400 grams", originalSummary: "300 grams" },
    { group: "volume", unitSummary: "1.5 pints", originalSummary: "3 cups" },
  ]);
  const reset = edit(reloaded, "volume", "");
  expect(parts(reset)).toEqual([parts(both)[0], parts(original)[1]]);
  expect(edit(reset, "weight", "")).toEqual(original);
});

it("adds later amounts only to their own measurement and restores the full recipe total", () => {
  const edited = edit(edit(original, "weight", "400 grams"), "volume", "2 cups");
  const updated = add(edited, "50g flour", "1 cup flour");
  expect(parts(updated)).toEqual([
    { group: "weight", unitSummary: "450 grams", originalSummary: "350 grams" },
    { group: "volume", unitSummary: "3 cups", originalSummary: "4 cups" },
  ]);
  expect(parts(edit(updated, "weight", ""))[0].unitSummary).toBe("350 grams");
});

it("preserves whole-item edits from earlier versions until reset", () => {
  const legacy = applyQuantityOverrideToState(original, "flour", "2 bags");
  expect(parts(legacy)).toHaveLength(1);
  expect(parts(legacy)[0].unitSummary).toBe("2 bags");
  expect(edit(legacy, parts(legacy)[0].group, "")).toEqual(original);
});

it("keeps counts, ranges, and unmeasured entries separate and ignores stale edits", () => {
  const mixed = add(original, "1 bag flour", "2-3 tbsp flour", "flour");
  expect(parts(edit(mixed, "measure:bag", "3 bags")).map(part => part.unitSummary))
    .toEqual(["300 grams", "3 cups", "3 bags", "2-3 tbsp", "As listed"]);
  expect(edit(mixed, "missing", "99")).toBe(mixed);
});

it("does not mistake identical independent edits for a legacy whole-item edit", () => {
  const both = edit(edit(original, "weight", "2 bags"), "volume", "2 bags");
  expect(parts(both).map(part => part.unitSummary)).toEqual(["2 bags", "2 bags"]);
  expect(parts(edit(both, parts(both)[0].group, "")).map(part => part.unitSummary))
    .toEqual(["300 grams", "2 bags"]);
});

describe("Change unit only", () => {
  it("restricts relabeling, editing and conversion to weight for grams", () => {
    expect(getUnitChangeOptions("200g").map(change => change.summary).sort())
      .toEqual(["200 kilograms", "200 ounces", "200 pounds"]);
    expect(getEditableMeasureOptions("gram").map(option => option.value).sort())
      .toEqual(["gram", "kilogram", "ounce", "pound"]);
    expect(getConvertibleMeasureOptions("200g").map(option => option.value).sort())
      .toEqual(["gram", "kilogram", "ounce", "pound"]);
    expect(convertQuantitySummary("200g", "cup")).toBeNull();
    expect(convertQuantitySummary("200g", "ounce")).toBe("7.05 ounces");
  });

  it.each([
    ["1½ fl. oz.", "1½ cups"], ["1 tablespoon", "1 cup"],
    ["1 1/2 fluid ounces", "1 1/2 cups"], ["2–3 tbsp.", "2–3 cups"],
  ])("preserves the amount in %s", (text, expected) => {
    expect(getUnitChangeOptions(text)).toContainEqual({ value: "cup", summary: expected });
    expect(getUnitChangeOptions(text).map(option => option.value)).not.toContain("gram");
    expect(getEditableMeasureOptions("cup").map(option => option.value)).not.toContain("gram");
    expect(getConvertibleMeasureOptions(text).map(option => option.value)).not.toContain("gram");
  });

  it.each(["1 bag", "2", "As listed", "to taste", "1 cup + 2 oz"])("keeps %s in the full editor", text => {
    expect(getUnitChangeOptions(text)).toEqual([]);
  });

  it("keeps previously saved cross-unit edits readable and resettable", () => {
    const changed = edit(original, "weight", "300 cups");
    expect(parts(changed).map(part => part.unitSummary)).toEqual(["300 cups", "3 cups"]);
    expect(edit(changed, parts(changed)[0].group, "")).toEqual(original);
  });
});

describe("measurement removal", () => {
  it("removes all contributions to one measurement without changing other edits", () => {
    const edited = edit(edit(original, "weight", "350 grams"), "volume", "1 pint");
    const remaining = removeItemFromState(edited, "flour", "weight");
    expect(parts(remaining)).toEqual([parts(edited)[1]]);
    expect(remaining.flour.entries).toHaveLength(2);
    expect(remaining.flour.order).toBe(edited.flour.order);
    expect(edited.flour.entries).toHaveLength(4);
    expect(removeItemFromState(remaining, "flour", "weight")).toBe(remaining);
    expect(removeItemFromState(remaining, "flour", "volume")).toEqual({});
  });

  it("allows an existing zero to be removed without removing the ingredient", () => {
    const zero = edit(original, "weight", "0 grams");
    expect(parts(removeItemFromState(zero, "flour", "weight"))).toEqual([parts(original)[1]]);
  });

  it("undo preserves completed sibling measurements, order, overrides and source", () => {
    const checked = setCrossedOffFlag(edit(original, "volume", "1 pint"), "flour", 123);
    const remaining = removeItemFromState(checked, "flour", "weight");
    const restored = addIngredientsToState(remaining, [
      { value: "300g flour", recipeId: "cake" },
    ], () => "restored", "start", true);
    expect(restored.flour.crossedOffAt).toBe(123);
    expect(restored.flour.order).toBe(checked.flour.order);
    expect(parts(restored)).toEqual([parts(checked)[1], { group: "weight", unitSummary: "300g" }]);
    expect(restored.flour.entries.at(-1)?.sourceRecipeId).toBe("cake");
  });

  it("ignores unknown groups and keeps the existing whole-item action", () => {
    expect(removeItemFromState(original, "flour", "unknown")).toBe(original);
    expect(removeItemFromState(original, "flour", "")).toBe(original);
    expect(removeItemFromState(original, "flour")).toEqual({});
  });
});
