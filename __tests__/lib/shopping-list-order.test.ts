/// <reference types="jest" />

import { planShoppingListAddOrders } from "@/lib/shopping-list-order";

describe("shopping list order planning", () => {
  it("places new and completed items first while keeping active duplicates in place", () => {
    const { orders, completedLabels } = planShoppingListAddOrders(
      ["rice", "carrot", "milk", "rice"],
      [
        { normalizedLabel: "rice", sortOrder: 2, crossedOffAt: null },
        { normalizedLabel: "carrot", sortOrder: 4, crossedOffAt: new Date(123) },
      ],
      { min: 2, max: 4 },
      "start"
    );

    expect(orders.get("rice")).toBe(2);
    expect(orders.get("carrot")).toBeLessThan(2);
    expect(orders.get("milk")).toBeLessThan(orders.get("carrot")!);
    expect([...completedLabels]).toEqual(["carrot"]);
  });

  it("honors an explicit end position for new items while restoring completed items to the top", () => {
    const { orders } = planShoppingListAddOrders(
      ["rice", "milk"],
      [{ normalizedLabel: "rice", sortOrder: 3, crossedOffAt: new Date(123) }],
      { min: 1, max: 3 },
      "end"
    );
    expect(orders.get("rice")).toBe(0);
    expect(orders.get("milk")).toBe(4);
  });

  it("preserves an active position when older data also has completed entries", () => {
    const { orders, completedLabels } = planShoppingListAddOrders(
      ["rice"],
      [
        { normalizedLabel: "rice", sortOrder: 1, crossedOffAt: new Date(123) },
        { normalizedLabel: "rice", sortOrder: 2, crossedOffAt: null },
      ],
      { min: 1, max: 2 },
      "start"
    );
    expect(orders.get("rice")).toBe(2);
    expect(completedLabels.has("rice")).toBe(true);
  });
});
