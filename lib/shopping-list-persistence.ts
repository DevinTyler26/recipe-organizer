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
