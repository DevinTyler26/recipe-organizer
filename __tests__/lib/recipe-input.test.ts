/// <reference types="jest" />

import {
  parseRecipeIngredients,
  shoppingIngredients,
  splitCommaPaste,
} from "@/lib/recipe-input";

describe("recipe ingredient input", () => {
  it("keeps preparation, quantities, and commas on the same line", () => {
    expect(parseRecipeIngredients("1 onion, peeled, diced\r\n1,000 g flour\r1.5 tsp salt")).toEqual([
      "1 onion, peeled, diced", "1,000 g flour", "1.5 tsp salt",
    ]);
  });

  it("cleans copied list formatting without changing fractions or ranges", () => {
    const paste = " •  1\u00a0 ½ cups\tflour\n- [x] 2-3 eggs\n☐salt\n1. ½ lemon\n[ ]\n\n";
    expect(parseRecipeIngredients(paste)).toEqual(["1 ½ cups flour", "2-3 eggs", "salt", "½ lemon"]);
  });

  it("splits only the explicitly comma-separated paste", () => {
    const paste = splitCommaPaste("milk,  eggs,\n• cheese,,");
    expect(parseRecipeIngredients("2 tomatoes, chopped\n" + paste)).toEqual([
      "2 tomatoes, chopped", "milk", "eggs", "cheese",
    ]);
  });

  it("keeps sections in the recipe and skips them when shopping", () => {
    const lines = parseRecipeIngredients("Ingredients\nDry ingredients\nflour\n**For the sauce**\n1 lime, for serving\nGarnish:\nmint");
    expect(lines).toHaveLength(7);
    expect(shoppingIngredients(lines)).toEqual(["flour", "1 lime, for serving", "mint"]);
    expect(shoppingIngredients(["## Ingredients", "• For the filling:", "☐"])).toEqual([]);
  });

  it("does not rewrite existing data on an unrelated edit", () => {
    const saved = ["Sauce:", "- 1   onion, diced", "salt", "salt"];
    expect(parseRecipeIngredients(saved.join("\n"), saved)).toEqual(saved);
    expect(shoppingIngredients(saved)).toEqual(["1 onion, diced", "salt", "salt"]);
    expect(saved[1]).toBe("- 1   onion, diced");
  });
});
