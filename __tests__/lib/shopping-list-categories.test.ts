import { POST } from "@/app/api/shopping-list/batch/route";
import { prisma } from "@/lib/prisma";
import { addIngredientsToState, setCrossedOffFlag, shoppingQuantityParts } from "@/lib/shopping-list";
import { groupShoppingItems, inferCategory, restoreCategoryOrder, readCategoryPreferences, setCategory } from "@/lib/shopping-list-categories";

jest.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ id: "guest" }) }));
jest.mock("@/lib/collaboration", () => ({ canAccessShoppingListOwner: async () => true }));
jest.mock("@/lib/prisma", () => ({ prisma: { $transaction: jest.fn() } }));

it.each([
  ["Baby spinach", "Produce"],
  ["Mangosteen", "Produce"],
  ["2 fresh mangosteens", "Produce"],
  ["Dried mangosteen", "Pantry"],
  ["Mangosteen juice", "Pantry"],
  ["Frozen dragon fruit", "Frozen"],
  ["Fresh lychees", "Produce"],
  ["Bok choy", "Produce"],
  ["Jalapeños", "Produce"],
  ["Canned jackfruit", "Pantry"],
  ["Oat milk", "Pantry"],
  ["Paneer", "Dairy & Eggs"],
  ["Naan", "Bakery"],
  ["Halibut", "Meat & Seafood"],
  ["Mangosteenish", "Other"],
  ["Ground beef", "Meat & Seafood"],
  ["Large eggs", "Dairy & Eggs"],
  ["Whole wheat bread", "Bakery"],
  ["Tomato sauce", "Pantry"],
  ["Frozen shrimp", "Frozen"],
  ["Foil", "Other"],
])("classifies %s as %s", (label, category) => {
  expect(inferCategory(label)).toBe(category);
});

it("groups active items in custom order and keeps completed rows separate", () => {
  const state = addIngredientsToState({}, [
    { value: "2 apples" }, { value: "1 cup flour" }, { value: "1 pear" }, { value: "3 eggs" },
  ], () => "id", "end");
  const checked = setCrossedOffFlag(state, "egg", 123);
  const corrected = setCategory({}, "flour", "Produce");
  const items = Object.entries(checked).map(([storageKey, record]) => ({
    ...record, category: corrected[storageKey], storageKey, id: storageKey, ownerId: "owner", ownerLabel: "List", isSelf: true,
    quantities: shoppingQuantityParts(record.entries), unitSummary: "", occurrences: 1, sources: [],
  }));
  const { groups, completed } = groupShoppingItems(items);
  expect(groups.get("Produce")?.map(item => item.storageKey)).toEqual(["apple", "flour", "pear"]);
  const sorted = groupShoppingItems(items, undefined, { Produce: ["pear", "apple", "egg"] });
  expect(sorted.groups.get("Produce")?.map(item => item.storageKey)).toEqual(["pear", "apple", "flour"]);
  expect(items.map(item => item.storageKey)).toEqual(["apple", "flour", "pear", "egg"]);
  expect(completed.map(item => item.storageKey)).toEqual(["egg"]);
  expect(setCategory(corrected, "flour", null)).toEqual({});
});

it("remembers a correction after removing an item and adding a different quantity", () => {
  const saved = setCategory({}, "apple", "Frozen");
  const restored = readCategoryPreferences(JSON.parse(JSON.stringify(saved)));
  const added = addIngredientsToState({}, [{ value: "2 apples" }], () => "new");
  expect(restored[Object.keys(added)[0]]).toBe("Frozen");
  expect(setCategory(restored, "apple", null)).toEqual({});
  expect(readCategoryPreferences({ apple: "unknown" })).toEqual({});
});

it("stores and resets a category for the selected list even without an active item", async () => {
  const upsert = jest.fn();
  const deleteMany = jest.fn();
  (prisma.$transaction as jest.Mock).mockImplementation(run =>
    run({ shoppingCategoryPreference: { upsert, deleteMany } })
  );
  const submit = (category: unknown) => POST(new Request("http://localhost/api/shopping-list/batch", {
    method: "POST",
    body: JSON.stringify({ operations: [{
      kind: "SET_CATEGORY", ownerId: "owner", label: "Apples", category, mutationId: "offline",
    }] }),
  }));
  const key = { ownerId: "owner", normalizedLabel: "apple" };
  expect((await submit("Frozen")).ok).toBe(true);
  expect(upsert).toHaveBeenCalledWith({
    where: { ownerId_normalizedLabel: key },
    create: { ...key, category: "Frozen" },
    update: { category: "Frozen" },
  });
  expect((await submit(null)).ok).toBe(true);
  expect(deleteMany).toHaveBeenCalledWith({ where: key });
  expect((await submit("invalid")).status).toBe(400);
  expect(upsert).toHaveBeenCalledTimes(1);
  expect(deleteMany).toHaveBeenCalledTimes(1);
});

it("restores the aisle order and fills gaps in older preferences", () => {
  const order = restoreCategoryOrder(["Bakery", "Pantry", "Bakery", "unknown"]);
  expect(order).toEqual(["Bakery", "Pantry", "Produce", "Meat & Seafood", "Dairy & Eggs", "Frozen", "Other"]);
  expect([...groupShoppingItems([], order).groups.keys()]).toEqual(order);
  expect(restoreCategoryOrder(null)[0]).toBe("Produce");
});
