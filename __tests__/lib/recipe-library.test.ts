/// <reference types="jest" />

import { searchRecipes, sortRecipes } from "@/lib/recipe-library";

const recipes = [
  { title: "Apple soup", summary: "Creamy lunch", ingredients: ["Apple", "Onion"], tags: ["Vegetarian"], isFavorite: false, order: 0, createdAt: "2024-01-01", updatedAt: "2024-03-01" },
  { title: "Bean salad", summary: null, ingredients: ["Beans", "Lemon"], tags: ["Quick"], isFavorite: true, order: 1, createdAt: "2024-02-01", updatedAt: "2024-02-01" },
  { title: "Carrot cake", summary: null, ingredients: ["Carrots"], tags: ["Dessert"], isFavorite: false, order: 2, createdAt: "2024-03-01", updatedAt: "2024-04-01" },
];

const titles = (items: { title: string }[]) => items.map((item) => item.title);

describe("recipe library", () => {
  it("searches titles, descriptions, ingredients and tags without regard to case", () => {
    expect(titles(searchRecipes(recipes, "  APPLE  "))).toEqual(["Apple soup"]);
    expect(titles(searchRecipes(recipes, "creamy vegetarian"))).toEqual(["Apple soup"]);
    expect(titles(searchRecipes(recipes, "lemon quick"))).toEqual(["Bean salad"]);
    expect(searchRecipes(recipes, "apple dessert")).toEqual([]);
    expect(searchRecipes(recipes, "  ")).toBe(recipes);
  });

  it("sorts titles and favorites without changing the saved order", () => {
    expect(titles(sortRecipes(recipes, "title-desc"))).toEqual(["Carrot cake", "Bean salad", "Apple soup"]);
    expect(titles(sortRecipes(recipes, "title-asc"))).toEqual(["Apple soup", "Bean salad", "Carrot cake"]);
    expect(titles(sortRecipes(recipes, "favorites-first"))).toEqual(["Bean salad", "Apple soup", "Carrot cake"]);
    expect(titles(sortRecipes(recipes, "default"))).toEqual(["Apple soup", "Bean salad", "Carrot cake"]);
    expect(titles(recipes)).toEqual(["Apple soup", "Bean salad", "Carrot cake"]);
  });

  it("sorts by creation and update dates", () => {
    expect(titles(sortRecipes(recipes, "newest"))).toEqual(["Carrot cake", "Bean salad", "Apple soup"]);
    expect(titles(sortRecipes(recipes, "oldest"))).toEqual(["Apple soup", "Bean salad", "Carrot cake"]);
    expect(titles(sortRecipes(recipes, "updated"))).toEqual(["Carrot cake", "Apple soup", "Bean salad"]);
  });

  it("uses update dates for older recipes and resolves equal dates consistently", () => {
    const legacy = recipes.map((recipe) => ({ ...recipe, createdAt: undefined, updatedAt: "2024-01-01" }));
    expect(titles(sortRecipes(legacy, "newest"))).toEqual(["Carrot cake", "Bean salad", "Apple soup"]);
    expect(titles(sortRecipes(legacy, "oldest"))).toEqual(["Apple soup", "Bean salad", "Carrot cake"]);
  });
});
