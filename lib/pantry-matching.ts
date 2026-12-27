import { parseIngredient, type IncomingIngredient } from "./shopping-list";

// Keep optional purchases distinct on the list but match the same pantry staple.
function pantryKey(key: string) {
  return key.replace(/ \(optional\)(?= |$)/i, "");
}

export function pantryLookup(items: { label: string }[]) {
  // Older pantry records may still include preparation notes in their keys.
  return new Set(items.map(({ label }) => pantryKey(parseIngredient(label).normalizedLabel)));
}

export function matchPantry(ingredients: IncomingIngredient[], pantry: Set<string>) {
  const skipped: { label: string; ingredient: IncomingIngredient }[] = [];
  const filtered = ingredients.filter((ingredient) => {
    if (!ingredient.recipeId) return true;
    const parsed = parseIngredient(ingredient.value);
    if (!parsed.normalizedLabel || !pantry.has(pantryKey(parsed.normalizedLabel))) return true;
    // Two sections of a recipe can require separate amounts of the same staple.
    skipped.push({ label: parsed.label, ingredient });
    return false;
  });
  return { filtered, skipped };
}
