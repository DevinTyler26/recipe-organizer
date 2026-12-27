import { shoppingQuantityParts, type ShoppingListState } from "./shopping-list";

export function changedShoppingItems(previous: ShoppingListState, next: ShoppingListState) {
  const rows: string[] = [];
  const quantities: string[] = [];
  for (const [key, item] of Object.entries(next)) {
    const before = previous[key];
    if (!before || before.crossedOffAt !== item.crossedOffAt) {
      rows.push(key);
      continue;
    }
    if (before === item) continue;
    const oldParts = shoppingQuantityParts(before.entries);
    const newParts = shoppingQuantityParts(item.entries);
    if (oldParts.length !== newParts.length || newParts.some((part, index) =>
      part.group !== oldParts[index].group || part.unitSummary !== oldParts[index].unitSummary
    )) {
      quantities.push(key);
    }
  }
  return { rows, quantities };
}
