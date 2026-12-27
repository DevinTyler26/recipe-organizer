import {
  addIngredientsToState,
  displayShoppingQuantity,
  shoppingQuantityParts,
  splitShoppingQuantity,
} from "@/lib/shopping-list";

describe("readable shopping amounts", () => {
  it.each([
    ["0.5 cups", "½ cup"],
    ["1.33 cups", "1⅓ cups"],
    ["3.67 cups", "3⅔ cups"],
    ["0.125 tsp", "⅛ tsp"],
    ["0.38 teaspoons", "⅜ teaspoon"],
    ["2.625 oz", "2⅝ oz"],
    ["0.875 pounds", "⅞ pound"],
    ["1 1/2 cups", "1½ cups"],
    ["1-1/2 tbsp.", "1½ tbsp."],
    ["1½ cups", "1½ cups"],
    ["0.5–1.5 cups", "½–1½ cups"],
    ["1/2 to 3/4 cup", "½ to ¾ cup"],
    ["1.5", "1½"],
  ])("displays %s as %s", (input, expected) => {
    expect(displayShoppingQuantity(input).summary).toBe(expected);
  });

  it.each(["8.0625 cups", "8.06 cups", "0.81 cups", "1.06 cups", "0 pounds", "As listed", "to taste", "2 cups + 8 oz", "0.0013 gallons",
    "2.49 cups", "4.44 pounds", "1.25 liters", "12.5 grams", "0.3331 cups", "3 bags",
  ])("preserves %s", text => {
    expect(displayShoppingQuantity(text).summary).toBe(text);
  });

  it("keeps a combined cup and spoon amount as one editable measurement", () => {
    const state = addIngredientsToState({}, [
      { value: "8 cups oil" }, { value: "1 tbsp oil" }, { value: "0.5 lb oil" },
    ], () => "id");
    const parts = shoppingQuantityParts(state.oil.entries);
    expect(parts.map(part => displayShoppingQuantity(part.unitSummary).summary))
      .toEqual(["8.06 cups", "½ lb"]);
    expect(splitShoppingQuantity(parts[0].unitSummary)).toMatchObject({ value: 8.06, unit: "cup" });
  });
});
