import { parseIngredient, addIngredientsToState, shoppingQuantity } from "@/lib/shopping-list";
import { matchPantry, pantryLookup } from "@/lib/pantry-matching";
import { parseRecipeIngredients, shoppingIngredients } from "@/lib/recipe-input";

describe("recipe to shopping list", () => {
  it("combines prepared ingredients across sections without rewriting the recipe", () => {
    const recipe = parseRecipeIngredients("For the sauce:\n• 2 onions, diced\nFor serving:\n1 chopped onion");
    const items = shoppingIngredients(recipe).map(value => ({ value, recipeId: "soup" }));
    const state = addIngredientsToState({}, items, () => "id");
    expect(Object.keys(state)).toEqual(["onion"]);
    expect(shoppingQuantity(state.onion.entries).unitSummary).toBe("3");
    expect(recipe).toEqual(["For the sauce:", "2 onions, diced", "For serving:", "1 chopped onion"]);
  });

  it.each([
    ["1 onion, peeled and finely diced", "onion"],
    ["1 cup chopped spinach", "spinach"],
    ["2 tbsp melted unsalted butter", "unsalted butter"],
    ["3 cloves garlic, minced", "garlic"],
    ["1 tsp salt, divided", "salt"],
    ["Salt to taste", "salt"],
    ["Water (as needed)", "water"],
    ["Cilantro, optional", "cilantro (optional)"],
    ["1 red onion, sliced", "red onion"],
    ["1 cup frozen spinach", "frozen spinach"],
    ["1 tsp garlic powder", "garlic powder"],
    ["1 can diced tomatoes", "diced tomato"],
    ["1 can beans, low sodium", "beans, low sodium"],
  ])("matches %s conservatively", (raw, expected) => {
    expect(parseIngredient(raw).normalizedLabel).toBe(expected);
  });

  it("recognizes legacy staples and retains each skipped quantity for review", () => {
    const pantry = pantryLookup([{ label: "Onions, Chopped" }, { label: "Salt" }]);
    const ingredients = ["1 onion", "2 onions, diced", "salt to taste", "Optional: 1 onion", "red onion"]
      .map(value => ({ value, recipeId: "soup" }));
    const quickAdd = { value: "onion" };
    const result = matchPantry([...ingredients, quickAdd], pantry);
    expect(result.filtered).toEqual([ingredients[4], quickAdd]);
    expect(result.skipped.map(item => item.ingredient)).toEqual(ingredients.slice(0, 4));
  });
});
