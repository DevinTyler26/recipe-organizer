import { matchPantry, pantryLookup } from "@/lib/pantry-matching";
import { shoppingIngredients } from "@/lib/recipe-input";
import { ingredientRow, recipeScales, scaleIngredient } from "@/lib/recipe-scaling";
import { addIngredientsToState, parseIngredient, summarizeEntries } from "@/lib/shopping-list";

it("scales each preview from the original ingredient", () => {
  const line = "1 1/2 cups flour";
  expect(recipeScales.map(({ factor }) => scaleIngredient(line, factor))).toEqual([
    "3/4 cups flour", line, "2 1/4 cups flour", "3 cups flour", "4 1/2 cups flour",
  ]);
});

it.each([
  ["⅓ cup milk", "1/6 cup milk"],
  ["1-1/2 tsp. salt", "3/4 tsp. salt"],
  ["1  1/2 cups flour", "3/4 cups flour"],
  ["1½cups sugar", "3/4cups sugar"],
  ["2 – 3 tbsp. oil", "1 – 1 1/2 tbsp. oil"],
  ["1/2 to 3/4 cup water", "1/4 to 3/8 cup water"],
  ["100–200g flour", "50–100g flour"],
  ["1.25kg rice", "0.625kg rice"],
  ["2 (14 oz) cans of tomatoes", "1 (14 oz) cans of tomatoes"],
  ["Optional: 1 egg", "Optional: 1/2 egg"],
  ["Salt to taste", "Salt to taste"],
  ["7Up", "7Up"],
  ["1/0 cup sugar", "1/0 cup sugar"],
])("halves %s and retains its shopping identity", (line, expected) => {
  const result = scaleIngredient(line, 0.5);
  expect(result).toBe(expected);
  const original = parseIngredient(line);
  expect(parseIngredient(result)).toMatchObject({
    normalizedLabel: original.normalizedLabel,
    measureText: original.measureText,
    amountValue: original.amountValue === null ? null : original.amountValue / 2,
  });
});

it("leaves numbered headings intact", () => {
  expect(scaleIngredient("2 toppings:", 0.5)).toBe("2 toppings:");
});

it("keeps skipped quantities and adds only the scaled contributions to existing totals", () => {
  const lines = ["Sauce:", "1 cup milk", "2 (400g) cans beans", "2 (14 oz) cans beans"];
  const preview = lines.map((line) => scaleIngredient(line, 1.5));
  const inputs = shoppingIngredients(preview).map((value) => ({ value, recipeId: "sauce" }));
  const { filtered, skipped } = matchPantry(inputs, pantryLookup([{ label: "milk" }]));
  expect(skipped[0].ingredient.value).toBe("1 1/2 cup milk");
  let id = 0;
  const createId = () => String(++id);
  const existing = addIngredientsToState({}, [{ value: "1 (400g) can beans" }], createId);
  const result = addIngredientsToState(existing, filtered, createId);
  expect(Object.keys(result)).toHaveLength(2);
  expect(summarizeEntries(result["bean (400 g)"].entries)).toBe("4 cans");
  expect(result["bean (14 oz)"].entries[0].amountValue).toBe(3);
  expect(existing["bean (400 g)"].entries).toHaveLength(1);
});

it.each([
  ["1 1/8 cup flour", "1⅛", "cups", "flour"],
  ["3/4 cups butter", "¾", "cup", "butter"],
  ["300g dark chocolate", "300", "g", "dark chocolate"],
  ["0.33 cup milk", "0.33", "cup", "milk"],
  ["1 eggs", "1", "", "egg"],
  ["1/2 to 3/4 cup oil", "½ to ¾", "cups", "oil"],
  ["3 (14 oz) cans of tomatoes", "3", "", "(14 oz) cans of tomatoes"],
  ["Salt to taste", "", "", "Salt to taste"],
  ["7Up", "", "", "7Up"],
])("aligns the preview for %s", (line, amount, unit, name) => {
  expect(ingredientRow(line)).toEqual({ amount, unit, name });
});
