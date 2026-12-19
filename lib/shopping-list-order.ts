type ExistingShoppingListOrder = {
  normalizedLabel: string;
  sortOrder: number | null;
  crossedOffAt: Date | null;
};

export function nextShoppingListTopOrder(minimum: number | null) {
  return (minimum ?? 0) - 1;
}

export function planShoppingListAddOrders(
  labels: string[],
  existing: ExistingShoppingListOrder[],
  bounds: { min: number | null; max: number | null },
  position: "start" | "end"
) {
  const orders = new Map<string, number>();
  const completedLabels = new Set<string>();

  // Existing active items retain their position, even if older data contains
  // both active and completed entries for the same label.
  for (const entry of existing) {
    if (entry.crossedOffAt !== null) {
      completedLabels.add(entry.normalizedLabel);
    } else if (!orders.has(entry.normalizedLabel)) {
      orders.set(entry.normalizedLabel, entry.sortOrder ?? 0);
    }
  }

  let top = nextShoppingListTopOrder(bounds.min);
  let bottom = bounds.max ?? -1;
  for (const label of new Set(labels)) {
    if (orders.has(label)) continue;
    const order = position === "start" || completedLabels.has(label)
      ? top--
      : ++bottom;
    orders.set(label, order);
  }

  return { orders, completedLabels };
}
