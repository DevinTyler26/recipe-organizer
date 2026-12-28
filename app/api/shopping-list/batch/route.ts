import { isCategory, type ShoppingCategory } from "@/lib/shopping-list-categories";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { planShoppingListAddOrders } from "@/lib/shopping-list-order";
import { measurementWhere, updateShoppingListCrossedOff, updateShoppingQuantity } from "@/lib/shopping-list-persistence";
import { getCurrentUser } from "@/lib/auth";
import { canAccessShoppingListOwner } from "@/lib/collaboration";
import {
  IncomingIngredient,
  normalizeLabel,
  parseIngredient,
} from "@/lib/shopping-list";

const MAX_BATCH_OPERATIONS = 250;

class BatchOperationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

type ParsedIngredientEntry = {
  parsed: ReturnType<typeof parseIngredient>;
  meta: {
    quantityOverride?: string;
    recipeId?: string;
    recipeTitle?: string;
  };
};

type ParsedBatchOperation =
  | {
      kind: "ADD_ITEMS";
      ownerId: string;
      position: "start" | "end";
      entries: ParsedIngredientEntry[];
      mutationId?: string;
      restoreMeasurement: boolean;
    }
  | { kind: "REMOVE_MEASUREMENT"; ownerId: string; normalizedLabel: string; group: string }
  | { kind: "REMOVE_ITEM"; ownerId: string; normalizedLabel: string }
  | { kind: "CLEAR_LIST"; ownerId: string }
  | { kind: "REORDER_ITEMS"; ownerId: string; order: string[] }
  | { kind: "SET_CATEGORY"; ownerId: string; normalizedLabel: string; category: ShoppingCategory | null }
  | { kind: "UPDATE_QUANTITY"; ownerId: string; label: string; quantity: string; group?: string }
  | {
      kind: "SET_CROSSED_OFF";
      ownerId: string;
      normalizedLabel: string;
      crossedOffAt: Date | null;
    };

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const rawOperations = (payload as { operations?: unknown })?.operations;
  let operations: ParsedBatchOperation[];
  try {
    operations = parseBatchOperations(rawOperations, user.id);
  } catch (error) {
    if (error instanceof BatchOperationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  const uniqueOwnerIds = Array.from(
    new Set(operations.map((operation) => operation.ownerId))
  );

  for (const ownerId of uniqueOwnerIds) {
    const hasAccess = await canAccessShoppingListOwner(user.id, ownerId);
    if (!hasAccess) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  try {
    await prisma.$transaction(async (tx) => {
      for (let index = 0; index < operations.length; index += 1) {
        await applyOperation(tx, operations[index], user.id, index);
      }
    });
    return NextResponse.json({ success: true, applied: operations.length });
  } catch (error) {
    if (error instanceof BatchOperationError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("Failed to apply batch shopping list updates", error);
    return NextResponse.json(
      { error: "Failed to apply shopping list updates" },
      { status: 500 }
    );
  }
}

function parseBatchOperations(
  rawOperations: unknown,
  fallbackOwnerId: string
): ParsedBatchOperation[] {
  if (!Array.isArray(rawOperations)) {
    throw new BatchOperationError("operations must be an array");
  }
  if (!rawOperations.length) {
    throw new BatchOperationError("operations cannot be empty");
  }
  if (rawOperations.length > MAX_BATCH_OPERATIONS) {
    throw new BatchOperationError(
      `operations cannot exceed ${MAX_BATCH_OPERATIONS}`
    );
  }
  return rawOperations.map((entry, index) =>
    parseOperation(entry, index, fallbackOwnerId)
  );
}

function parseOperation(
  rawOperation: unknown,
  index: number,
  fallbackOwnerId: string
): ParsedBatchOperation {
  if (!rawOperation || typeof rawOperation !== "object") {
    throw new BatchOperationError(
      `Operation ${index + 1} must be an object`
    );
  }

  const operationRecord = rawOperation as Record<string, unknown>;
  const { kind } = operationRecord as { kind?: unknown };
  if (typeof kind !== "string") {
    throw new BatchOperationError(
      `Operation ${index + 1} is missing a kind`
    );
  }

  switch (kind) {
    case "ADD_ITEMS":
      return parseAddItemsOperation(operationRecord, index, fallbackOwnerId);
    case "SET_CATEGORY": {
      const { category } = operationRecord;
      if (category !== null && !isCategory(category)) {
        throw new BatchOperationError(`Operation ${index + 1} has an invalid category`);
      }
      const ownerId = resolveOwnerId(operationRecord.ownerId, fallbackOwnerId, index);
      const normalizedLabel = normalizeLabelInput(operationRecord.label, index);
      return { kind, ownerId, normalizedLabel, category };
    }
    case "REMOVE_MEASUREMENT": {
      const { group } = operationRecord;
      if (typeof group !== "string" || !group.trim()) {
        throw new BatchOperationError(`Operation ${index + 1} needs a measurement group`);
      }
      const ownerId = resolveOwnerId(operationRecord.ownerId, fallbackOwnerId, index);
      const normalizedLabel = normalizeLabelInput(operationRecord.label, index);
      return { kind, ownerId, normalizedLabel, group };
    }
    case "REMOVE_ITEM":
      return parseRemoveItemOperation(operationRecord, index, fallbackOwnerId);
    case "CLEAR_LIST":
      return parseClearListOperation(operationRecord, index, fallbackOwnerId);
    case "REORDER_ITEMS":
      return parseReorderOperation(operationRecord, index, fallbackOwnerId);
    case "UPDATE_QUANTITY":
      return parseUpdateQuantityOperation(
        operationRecord,
        index,
        fallbackOwnerId
      );
    case "SET_CROSSED_OFF":
      return parseSetCrossedOffOperation(
        operationRecord,
        index,
        fallbackOwnerId
      );
    default:
      throw new BatchOperationError(
        `Operation ${index + 1} has an unsupported kind: ${kind}`
      );
  }
}

function parseAddItemsOperation(
  rawOperation: Record<string, unknown>,
  index: number,
  fallbackOwnerId: string
): ParsedBatchOperation {
  const ownerId = resolveOwnerId(rawOperation.ownerId, fallbackOwnerId, index);
  const ingredients = rawOperation.ingredients;
  if (!Array.isArray(ingredients)) {
    throw new BatchOperationError(
      `Operation ${index + 1} ingredients must be an array`
    );
  }

  const parsedEntries = ingredients
    .map((incoming) => incoming as IncomingIngredient)
    .filter((item): item is IncomingIngredient => typeof item?.value === "string")
    .map((item) => ({
      parsed: parseIngredient(item.value),
      meta: {
        quantityOverride: typeof item.quantityOverride === "string" ? item.quantityOverride : undefined,
        recipeId: typeof item.recipeId === "string" ? item.recipeId : undefined,
        recipeTitle:
          typeof item.recipeTitle === "string" ? item.recipeTitle : undefined,
      },
    }))
    .filter(({ parsed }) => Boolean(parsed.label && parsed.normalizedLabel));

  if (!parsedEntries.length) {
    throw new BatchOperationError(
      `Operation ${index + 1} did not include any valid ingredients`
    );
  }

  const requestedPosition =
    typeof rawOperation.position === "string" &&
    rawOperation.position.toLowerCase() === "end"
      ? "end"
      : "start";

  return {
    kind: "ADD_ITEMS",
    ownerId,
    position: requestedPosition,
    entries: parsedEntries,
    mutationId: typeof rawOperation.mutationId === "string" &&
      /^[a-zA-Z0-9-]{1,64}$/.test(rawOperation.mutationId)
      ? rawOperation.mutationId : undefined,
    restoreMeasurement: rawOperation.restoreMeasurement === true,
  };
}

function parseRemoveItemOperation(
  rawOperation: Record<string, unknown>,
  index: number,
  fallbackOwnerId: string
): ParsedBatchOperation {
  const ownerId = resolveOwnerId(rawOperation.ownerId, fallbackOwnerId, index);
  const normalizedLabel = normalizeLabelInput(rawOperation.label, index);
  return { kind: "REMOVE_ITEM", ownerId, normalizedLabel };
}

function parseClearListOperation(
  rawOperation: Record<string, unknown>,
  index: number,
  fallbackOwnerId: string
): ParsedBatchOperation {
  const ownerId = resolveOwnerId(rawOperation.ownerId, fallbackOwnerId, index);
  return { kind: "CLEAR_LIST", ownerId };
}

function parseReorderOperation(
  rawOperation: Record<string, unknown>,
  index: number,
  fallbackOwnerId: string
): ParsedBatchOperation {
  const ownerId = resolveOwnerId(rawOperation.ownerId, fallbackOwnerId, index);
  const order = rawOperation.order;
  if (!Array.isArray(order) || order.some((entry) => typeof entry !== "string")) {
    throw new BatchOperationError(
      `Operation ${index + 1} order must be an array of strings`
    );
  }
  const normalizedOrder = order
    .map((entry) => normalizeLabel(entry))
    .filter((entry): entry is string => Boolean(entry));
  if (!normalizedOrder.length) {
    throw new BatchOperationError(
      `Operation ${index + 1} order must include at least one label`
    );
  }
  const deduped: string[] = [];
  const seen = new Set<string>();
  normalizedOrder.forEach((entry) => {
    if (seen.has(entry)) {
      return;
    }
    seen.add(entry);
    deduped.push(entry);
  });
  return { kind: "REORDER_ITEMS", ownerId, order: deduped };
}

function parseUpdateQuantityOperation(
  rawOperation: Record<string, unknown>,
  index: number,
  fallbackOwnerId: string
): ParsedBatchOperation {
  const ownerId = resolveOwnerId(rawOperation.ownerId, fallbackOwnerId, index);
  if (typeof rawOperation.label !== "string" || !rawOperation.label.trim()) {
    throw new BatchOperationError(
      `Operation ${index + 1} label is required for quantity updates`
    );
  }
  const { quantity, group } = rawOperation;
  if (group !== undefined && (typeof group !== "string" || !group)) {
    throw new BatchOperationError(`Operation ${index + 1} has an invalid measurement group`);
  }
  if (typeof quantity !== "string") {
    throw new BatchOperationError(`Operation ${index + 1} quantity must be a string`);
  }
  return {
    kind: "UPDATE_QUANTITY",
    ownerId,
    label: rawOperation.label.trim(),
    quantity,
    group,
  };
}

function parseSetCrossedOffOperation(
  rawOperation: Record<string, unknown>,
  index: number,
  fallbackOwnerId: string
): ParsedBatchOperation {
  const ownerId = resolveOwnerId(rawOperation.ownerId, fallbackOwnerId, index);
  const normalizedLabel = normalizeLabelInput(rawOperation.label, index);
  const crossedOffAt = normalizeCrossedOffInput(rawOperation.crossedOffAt, index);
  return {
    kind: "SET_CROSSED_OFF",
    ownerId,
    normalizedLabel,
    crossedOffAt,
  };
}

function resolveOwnerId(
  ownerId: unknown,
  fallbackOwnerId: string,
  index: number
): string {
  if (typeof ownerId === "string" && ownerId.trim().length) {
    return ownerId.trim();
  }
  if (fallbackOwnerId) {
    return fallbackOwnerId;
  }
  throw new BatchOperationError(
    `Operation ${index + 1} is missing owner context`
  );
}

function normalizeLabelInput(value: unknown, index: number): string {
  if (typeof value !== "string" || !value.trim().length) {
    throw new BatchOperationError(
      `Operation ${index + 1} label is required`
    );
  }
  // Mutation labels are stored item keys, so preserve numbers and unit words.
  const normalized = normalizeLabel(value);
  if (!normalized) {
    throw new BatchOperationError(
      `Operation ${index + 1} label could not be normalized`
    );
  }
  return normalized;
}

function normalizeCrossedOffInput(value: unknown, index: number): Date | null {
  if (value === null) {
    return null;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value);
  }
  if (typeof value === "string" && value.trim().length) {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new BatchOperationError(
        `Operation ${index + 1} crossedOffAt is invalid`
      );
    }
    return parsed;
  }
  throw new BatchOperationError(
    `Operation ${index + 1} crossedOffAt must be a timestamp or null`
  );
}

async function applyOperation(
  tx: Prisma.TransactionClient,
  operation: ParsedBatchOperation,
  userId: string,
  index: number
) {
  switch (operation.kind) {
    case "ADD_ITEMS":
      await applyAddItems(tx, operation, userId);
      return;
    case "SET_CATEGORY": {
      const { ownerId, normalizedLabel, category } = operation;
      if (category === null) {
        await tx.shoppingCategoryPreference.deleteMany({ where: { ownerId, normalizedLabel } });
      } else {
        await tx.shoppingCategoryPreference.upsert({
          where: { ownerId_normalizedLabel: { ownerId, normalizedLabel } },
          create: { ownerId, normalizedLabel, category },
          update: { category },
        });
      }
      return;
    }
    case "REMOVE_MEASUREMENT":
      await tx.shoppingListEntry.deleteMany({
        where: await measurementWhere(tx, operation.ownerId, operation.normalizedLabel, operation.group),
      });
      return;
    case "REMOVE_ITEM":
      await tx.shoppingListEntry.deleteMany({
        where: { ownerId: operation.ownerId, normalizedLabel: operation.normalizedLabel },
      });
      return;
    case "CLEAR_LIST":
      await tx.shoppingListEntry.deleteMany({ where: { ownerId: operation.ownerId } });
      return;
    case "REORDER_ITEMS":
      await applyReorder(tx, operation, userId);
      return;
    case "UPDATE_QUANTITY":
      await applyQuantityUpdate(tx, operation, userId, index);
      return;
    case "SET_CROSSED_OFF":
      await applyCrossedOffUpdate(tx, operation, userId, index);
      return;
  }
}

async function applyAddItems(
  tx: Prisma.TransactionClient,
  operation: Extract<ParsedBatchOperation, { kind: "ADD_ITEMS" }>,
  userId: string
) {
  const uniqueLabels = Array.from(
    new Set(operation.entries.map(({ parsed }) => parsed.normalizedLabel))
  );

  const entryId = (index: number) => operation.mutationId
    ? JSON.stringify([userId, operation.ownerId, operation.mutationId, index])
    : undefined;
  const existingOrders = await tx.shoppingListEntry.findMany({
    where: { ownerId: operation.ownerId, normalizedLabel: { in: uniqueLabels } },
    select: { id: true, normalizedLabel: true, sortOrder: true, crossedOffAt: true },
    orderBy: { sortOrder: "asc" },
  });
  // A replay must not restore an item crossed off after the first submission.
  if (operation.mutationId && existingOrders.some((row) => row.id === entryId(0))) return;
  const bounds = await tx.shoppingListEntry.aggregate({
    where: { ownerId: operation.ownerId },
    _max: { sortOrder: true },
    _min: { sortOrder: true },
  });
  const { orders: orderAssignments, completedLabels } = planShoppingListAddOrders(
    uniqueLabels, existingOrders,
    { min: bounds._min.sortOrder, max: bounds._max.sortOrder },
    operation.position
  );

  const restoring = new Map<string, (typeof existingOrders)[number]>();
  if (operation.restoreMeasurement) {
    for (const row of existingOrders) restoring.set(row.normalizedLabel, row);
  }
  // The open page and Background Sync can both submit an offline addition.
  // Keep distinct ingredients (and intentional repeat additions) separate.
  const entriesToCreate = operation.entries.map(({ parsed, meta }, index) => ({
    id: entryId(index),
    ownerId: operation.ownerId,
    createdById: userId,
    updatedById: userId,
    label: parsed.label,
    normalizedLabel: parsed.normalizedLabel,
    quantityText: parsed.quantityText || "As listed",
    amountValue: parsed.amountValue,
    measureText: parsed.measureText || null,
    quantityOverride: meta.quantityOverride,
    sourceRecipeId: meta.recipeId,
    sourceRecipeTitle: meta.recipeTitle,
    sortOrder: restoring.get(parsed.normalizedLabel)?.sortOrder ?? orderAssignments.get(parsed.normalizedLabel) ?? 0,
    crossedOffAt: restoring.get(parsed.normalizedLabel)?.crossedOffAt ?? null,
  }));

  if (!operation.restoreMeasurement && completedLabels.size) {
    await tx.shoppingListEntry.deleteMany({
      where: {
        ownerId: operation.ownerId,
        normalizedLabel: { in: Array.from(completedLabels) },
        crossedOffAt: { not: null },
      },
    });
  }
  if (!operation.restoreMeasurement && uniqueLabels.length) {
    await tx.shoppingListEntry.updateMany({
      where: {
        ownerId: operation.ownerId,
        normalizedLabel: { in: uniqueLabels },
      },
      data: { crossedOffAt: null, updatedById: userId },
    });
  }

  await tx.shoppingListEntry.createMany({ data: entriesToCreate, skipDuplicates: true });
}

async function applyReorder(
  tx: Prisma.TransactionClient,
  operation: Extract<ParsedBatchOperation, { kind: "REORDER_ITEMS" }>,
  userId: string
) {
  for (let index = 0; index < operation.order.length; index += 1) {
    const label = operation.order[index];
    await tx.shoppingListEntry.updateMany({
      where: { ownerId: operation.ownerId, normalizedLabel: label },
      data: { sortOrder: index, updatedById: userId },
    });
  }
}

async function applyQuantityUpdate(
  tx: Prisma.TransactionClient,
  operation: Extract<ParsedBatchOperation, { kind: "UPDATE_QUANTITY" }>,
  userId: string,
  index: number
) {
  const normalizedLabel = normalizeLabel(operation.label);
  if (!normalizedLabel) {
    throw new BatchOperationError(
      `Operation ${index + 1} label could not be normalized`
    );
  }

  const { count } = await updateShoppingQuantity(
    tx, operation.ownerId, normalizedLabel, userId, operation.quantity, operation.group
  );
  if (!count) {
    throw new BatchOperationError(`Operation ${index + 1} item not found`, 404);
  }
}

async function applyCrossedOffUpdate(
  tx: Prisma.TransactionClient,
  operation: Extract<ParsedBatchOperation, { kind: "SET_CROSSED_OFF" }>,
  userId: string,
  index: number
) {
  const result = await updateShoppingListCrossedOff(
    tx, operation.ownerId, operation.normalizedLabel, operation.crossedOffAt, userId
  );
  if (result.count === 0) {
    throw new BatchOperationError(
      `Operation ${index + 1} item not found`,
      404
    );
  }
}
