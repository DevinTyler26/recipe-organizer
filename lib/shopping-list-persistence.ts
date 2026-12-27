import { quantityGroups, storedQuantityOverride } from "./shopping-list";
import type { Prisma } from "@prisma/client";
import { nextShoppingListTopOrder } from "@/lib/shopping-list-order";

export async function updateShoppingListCrossedOff(
  tx: Prisma.TransactionClient,
  ownerId: string,
  normalizedLabel: string,
  crossedOffAt: Date | null,
  userId: string
) {
  let restoredOrder: number | undefined;
  if (crossedOffAt === null) {
    const completed = await tx.shoppingListEntry.findFirst({
      where: { ownerId, normalizedLabel, crossedOffAt: { not: null } },
      select: { id: true },
    });
    if (completed) {
      const bounds = await tx.shoppingListEntry.aggregate({
        where: { ownerId },
        _min: { sortOrder: true },
      });
      restoredOrder = nextShoppingListTopOrder(bounds._min.sortOrder);
    }
  }

  return tx.shoppingListEntry.updateMany({
    where: { ownerId, normalizedLabel },
    data: {
      crossedOffAt,
      updatedById: userId,
      ...(restoredOrder === undefined ? {} : { sortOrder: restoredOrder }),
    },
  });
}

export async function measurementWhere(
  tx: Prisma.TransactionClient,
  ownerId: string,
  normalizedLabel: string,
  group?: string
) {
  const where: Prisma.ShoppingListEntryWhereInput = { ownerId, normalizedLabel };
  // Older clients and queued operations intentionally address the whole item.
  if (group !== undefined) {
    const entries = await tx.shoppingListEntry.findMany({
      where,
      select: {
        id: true, quantityText: true, quantityOverride: true,
        amountValue: true, measureText: true,
      },
    });
    const targets = quantityGroups(entries).get(group);
    where.id = { in: targets?.map(entry => entry.id) ?? [] };
  }
  return where;
}

export async function updateShoppingQuantity(
  tx: Prisma.TransactionClient,
  ownerId: string,
  normalizedLabel: string,
  userId: string,
  quantity: string,
  group?: string
) {
  const where = await measurementWhere(tx, ownerId, normalizedLabel, group);
  return tx.shoppingListEntry.updateMany({
    where,
    data: { quantityOverride: storedQuantityOverride(quantity, group) ?? null, updatedById: userId },
  });
}
