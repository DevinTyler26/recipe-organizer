export const RECIPE_SORT_OPTIONS = [
  ["default", "Custom order", "Custom"],
  ["title-asc", "Alphabetical A–Z", "A-Z"],
  ["title-desc", "Alphabetical Z–A", "Z-A"],
  ["newest", "Newest added", "Newest"],
  ["oldest", "Oldest added", "Oldest"],
  ["updated", "Recently updated", "Updated"],
  ["favorites-first", "Favorites first", "Favorites"],
] as const;
export type RecipeSortMode = (typeof RECIPE_SORT_OPTIONS)[number][0];

type LibraryRecipe = {
  title: string;
  summary: string | null;
  ingredients: string[];
  tags: string[];
  isFavorite: boolean;
  order: number;
  createdAt?: string | null;
  updatedAt: string;
};

function timestamp(value?: string | null): number | null {
  const parsed = value ? Date.parse(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function compareDates(a: number | null, b: number | null, newest: boolean): number {
  if (a === null) return b === null ? 0 : 1;
  if (b === null) return -1;
  return newest ? b - a : a - b;
}

export function sortRecipes<T extends LibraryRecipe>(recipes: T[], mode: RecipeSortMode): T[] {
  if (mode === "default") return recipes;
  return [...recipes].sort((a, b) => {
    switch (mode) {
      case "title-asc":
        return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
      case "title-desc":
        return b.title.localeCompare(a.title, undefined, { sensitivity: "base" });
      case "newest":
      case "oldest": {
        const newest = mode === "newest";
        const dateOrder = compareDates(
          timestamp(a.createdAt ?? a.updatedAt),
          timestamp(b.createdAt ?? b.updatedAt),
          newest
        );
        // Older recipes can share a timestamp.
        return dateOrder || (newest ? b.order - a.order : a.order - b.order);
      }
      case "updated":
        return compareDates(timestamp(a.updatedAt), timestamp(b.updatedAt), true);
      case "favorites-first":
        return Number(b.isFavorite) - Number(a.isFavorite);
    }
  });
}

export function searchRecipes<T extends LibraryRecipe>(recipes: T[], query: string): T[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return recipes;
  return recipes.filter((recipe) => {
    const text = [recipe.title, recipe.summary ?? "", ...recipe.ingredients, ...recipe.tags]
      .join(" ").toLowerCase();
    return terms.every((term) => text.includes(term));
  });
}
