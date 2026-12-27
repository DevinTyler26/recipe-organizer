import { POST } from "@/app/api/shopping-list/batch/route";
import { prisma } from "@/lib/prisma";

jest.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ id: "guest" }) }));
jest.mock("@/lib/collaboration", () => ({ canAccessShoppingListOwner: async () => true }));
jest.mock("@/lib/prisma", () => ({ prisma: { $transaction: jest.fn() } }));

it("deduplicates page and worker retries without merging intentional additions", async () => {
  const rows = new Map<string, { id: string; normalizedLabel: string }>();
  const entry = {
    findMany: async () => [...rows.values()],
    aggregate: async () => ({ _min: { sortOrder: 0 }, _max: { sortOrder: 0 } }),
    updateMany: jest.fn(),
    createMany: jest.fn(({ data, skipDuplicates }) => {
      expect(skipDuplicates).toBe(true);
      for (const row of data) rows.set(row.id, row);
    }),
  };
  (prisma.$transaction as jest.Mock).mockImplementation((run) =>
    run({ shoppingListEntry: entry })
  );

  const submit = async (mutationId: string) => {
    const operation = {
      kind: "ADD_ITEMS",
      ownerId: "owner",
      mutationId,
      ingredients: [{ value: "1 cup flour" }, { value: "1 cup flour" }],
    };
    const response = await POST(new Request("http://localhost/api/shopping-list/batch", {
      method: "POST",
      body: JSON.stringify({ operations: [operation] }),
    }));
    expect(response.ok).toBe(true);
  };

  await Promise.all([submit("first"), submit("first")]);
  expect(rows.size).toBe(2);
  entry.updateMany.mockClear();
  await submit("first");
  expect(entry.updateMany).not.toHaveBeenCalled();
  await submit("second");
  expect(rows.size).toBe(4);
});
