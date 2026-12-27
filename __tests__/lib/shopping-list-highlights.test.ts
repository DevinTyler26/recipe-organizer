import { addIngredientsToState, setCrossedOffFlag } from "@/lib/shopping-list";
import { changedShoppingItems } from "@/lib/shopping-list-highlights";

const rice = addIngredientsToState({}, [{ value: "2 cups rice" }], () => "one");

it("highlights the new row and only the changed quantity on an existing row", () => {
  const updated = addIngredientsToState(rice, [
    { value: "3 cups rice" }, { value: "milk" },
  ], () => "two");
  expect(changedShoppingItems(rice, updated)).toEqual({
    rows: ["milk"], quantities: ["rice"],
  });
});

it("highlights a completion but ignores deletions and identical refreshes", () => {
  expect(changedShoppingItems(rice, setCrossedOffFlag(rice, "rice", 1)).rows).toEqual(["rice"]);
  expect(changedShoppingItems(rice, {})).toEqual({ rows: [], quantities: [] });
  expect(changedShoppingItems(rice, structuredClone(rice))).toEqual({ rows: [], quantities: [] });
});
