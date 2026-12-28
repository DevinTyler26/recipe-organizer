"use client";

import { CategoryHeading, ShoppingSortControls, CategoryPicker, useCategoryItemOrder, useShoppingView } from "./category-controls";
import { groupShoppingItems } from "@/lib/shopping-list-categories";
import Link from "next/link";
import { signIn, useSession } from "next-auth/react";
import { AnimatePresence, motion, type Transition } from "framer-motion";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type CSSProperties,
  type TouchEvent,
} from "react";
import { AppNav } from "@/components/app-nav";
import { useCollaborationUI } from "@/components/collaboration-ui-context";
import { useShoppingList } from "@/components/shopping-list-context";
import { useToast } from "@/components/toast-provider";
import {
  displayShoppingQuantity,
  quantityGroups,
  type IncomingIngredient,
  type QuantityEntry,
  type ShoppingListItem,
} from "@/lib/shopping-list";

import { QuantityRow } from "./quantity-pill";

const SWIPE_TRIGGER_THRESHOLD = 64;
const SWIPE_MAX_OFFSET = 120;
const INTERACTIVE_SWIPE_SELECTOR =
  "button, a, input, textarea, select, [role='button']";
const MAX_ORDER_RESTORE_ATTEMPTS = 50;
const LIST_LAYOUT_TRANSITION: Transition = {
  type: "spring",
  damping: 32,
  stiffness: 420,
  mass: 0.4,
};

type SwipeSession = {
  key: string;
  startX: number;
  startY: number;
  deltaX: number;
  direction: "pending" | "horizontal" | "vertical";
};

type SwipePreviewState = {
  key: string | null;
  deltaX: number;
  isActive: boolean;
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

type SortableRenderProps = {
  ref: (node: HTMLLIElement | null) => void;
  style: CSSProperties;
  dragHandleProps: Record<string, unknown> | null;
  isDragging: boolean;
};

const SortableListItem = ({
  item,
  children,
}: {
  item: ShoppingListItem;
  children: (props: SortableRenderProps) => ReactNode;
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.storageKey });
  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  const dragHandleProps = { ...attributes, ...listeners } as Record<
    string,
    unknown
  >;
  return children({
    ref: setNodeRef,
    style,
    dragHandleProps,
    isDragging,
  });
};

const normalizeUndoValue = (...parts: Array<string | null | undefined>) =>
  parts
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

const entriesToUndoIngredients = (
  label: string,
  entries: QuantityEntry[]
): IncomingIngredient[] =>
  entries.map((entry) => {
    const rawQuantity = entry.quantityText?.trim() || "";
    const normalizedQuantity = rawQuantity.toLowerCase();
    const hasMeaningfulQuantity =
      normalizedQuantity.length > 0 && normalizedQuantity !== "as listed";
    const quantityText = hasMeaningfulQuantity ? rawQuantity : "";
    const measureText = entry.measureText?.trim() || "";
    const includeMeasure = !quantityText && measureText;
    return {
      value: normalizeUndoValue(
        quantityText || null,
        includeMeasure ? measureText : null,
        label
      ),
      quantityOverride: entry.quantityOverride,
      recipeId: entry.sourceRecipeId ?? undefined,
      recipeTitle: entry.sourceRecipeTitle ?? undefined,
    };
  });

const fallbackUndoIngredient = (
  item: ShoppingListItem
): IncomingIngredient[] => {
  const hasInformativeSummary = (() => {
    if (!item.unitSummary) {
      return false;
    }
    const normalized = item.unitSummary.trim().toLowerCase();
    return (
      normalized.length > 1 && normalized !== "—" && normalized !== "as listed"
    );
  })();
  const summary = hasInformativeSummary
    ? `${item.unitSummary} ${item.label}`
    : item.label;
  return [
    {
      value: summary.replace(/\s+/g, " ").trim() || item.label,
    },
  ];
};

function revealHighlight(list: HTMLElement | null, target: HTMLElement | undefined) {
  if (!list || !target) return;
  const bounds = list.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  const bottom = Math.min(bounds.bottom, window.visualViewport?.height ?? window.innerHeight);
  if (rect.top >= bounds.top && rect.bottom <= bottom) return;
  list.scrollBy({
    top: (rect.top + rect.bottom - bounds.top - bottom) / 2,
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
  });
}

export default function ShoppingListPage() {
  const { status } = useSession();
  const isAuthenticated = status === "authenticated";
  const {
    addItems,
    items,
    lists,
    selectedListId,
    removeItem,
    clearList,
    reorderItems,
    setCrossedOff,
    getEntriesForItem,
    updateCategory,
    updateQuantity,
    isSyncing,
    externalUpdateNotice,
    acknowledgeExternalUpdate,
    pantryItems,
    isPantrySyncing,
    addPantryItem,
    removePantryItem,
    refreshPantry,
    highlightedQuantityKeys,
    clearQuantityHighlights,
    highlightedItemKeys,
    clearItemHighlights,
  } = useShoppingList();
  const { showToast } = useToast();
  const { refreshCollaborations } = useCollaborationUI();
  const view = useShoppingView();
  const [hasHydrated, setHasHydrated] = useState(false);
  const [isConfirmingClear, setIsConfirmingClear] = useState(false);
  const [expandedLabel, setExpandedLabel] = useState<string | null>(null);
  const [showCompleted, setShowCompleted] = useState(false);
  const [quickAddDraft, setQuickAddDraft] = useState("");
  const [quickAddError, setQuickAddError] = useState<string | null>(null);
  const [pantryDraft, setPantryDraft] = useState("");
  const [pantryError, setPantryError] = useState<string | null>(null);
  const [isPantrySaving, setIsPantrySaving] = useState(false);
  const [removingPantryId, setRemovingPantryId] = useState<string | null>(null);
  const swipeSessionRef = useRef<SwipeSession | null>(null);
  const listScrollRef = useRef<HTMLDivElement>(null);
  const quickAddInputRef = useRef<HTMLInputElement | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const pendingOrderRestoresRef = useRef<
    Map<string, Map<string, { snapshot: string[]; attempts: number }>>
  >(new Map());
  const [swipePreview, setSwipePreview] = useState<SwipePreviewState>({
    key: null,
    deltaX: 0,
    isActive: false,
  });
  const activeList =
    lists.find((list) => list.ownerId === selectedListId) ?? lists[0] ?? null;
  const activeOwnerId = activeList?.ownerId ?? null;
  const { itemOrder, reorderCategoryItems } = useCategoryItemOrder(activeOwnerId);
  const activeQuantityHighlightKeys = useMemo(
    () =>
      activeOwnerId
        ? highlightedQuantityKeys.filter((key) =>
            key.startsWith(`${activeOwnerId}::`)
          )
        : [],
    [activeOwnerId, highlightedQuantityKeys]
  );
  useEffect(() => {
    if (!hasHydrated || !activeQuantityHighlightKeys.length) {
      return;
    }
    const highlightedButtons = Array.from(
      document.querySelectorAll<HTMLElement>(
        "[data-quantity-highlight-key]"
      )
    ).filter((button) =>
      activeQuantityHighlightKeys.includes(
        button.dataset.quantityHighlightKey ?? ""
      )
    );
    revealHighlight(listScrollRef.current, highlightedButtons.at(-1));
    const timeout = window.setTimeout(
      () => clearQuantityHighlights(activeQuantityHighlightKeys),
      2000
    );
    return () => window.clearTimeout(timeout);
  }, [
    activeQuantityHighlightKeys,
    clearQuantityHighlights,
    hasHydrated,
  ]);
  const activeItemHighlightKeys = useMemo(
    () =>
      activeOwnerId
        ? highlightedItemKeys.filter((key) =>
            key.startsWith(`${activeOwnerId}::`)
          )
        : [],
    [activeOwnerId, highlightedItemKeys]
  );
  useEffect(() => {
    if (!hasHydrated || !activeItemHighlightKeys.length) {
      return;
    }
    const newestKey = activeItemHighlightKeys.at(-1);
    const frame = window.requestAnimationFrame(() => {
      const row = Array.from(document.querySelectorAll<HTMLElement>("[data-item-highlight-key]"))
        .find(element => element.dataset.itemHighlightKey === newestKey);
      revealHighlight(listScrollRef.current, row);
    });
    const timeout = window.setTimeout(
      () => clearItemHighlights(activeItemHighlightKeys),
      2000
    );
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timeout);
    };
  }, [activeItemHighlightKeys, clearItemHighlights, hasHydrated]);
  const emptyState = items.length === 0;
  const readyItemsCount = useMemo(
    () => items.filter((item) => !item.crossedOffAt).length,
    [items]
  );
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { delay: 120, tolerance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const sortableActiveKeys = useMemo(() => {
    if (!activeOwnerId) {
      return [];
    }
    return items
      .filter((item) => item.ownerId === activeOwnerId && !item.crossedOffAt)
      .map((item) => item.storageKey);
  }, [activeOwnerId, items]);

  const handleDragEnd = useCallback(
    ({ active, over }: DragEndEvent) => {
      if (!activeOwnerId || !over || active.id === over.id) {
        return;
      }
      const ownerItems = items.filter(
        (entry) => entry.ownerId === activeOwnerId
      );
      const activeKeys = ownerItems
        .filter((entry) => !entry.crossedOffAt)
        .map((entry) => entry.storageKey);
      const fromIndex = activeKeys.indexOf(active.id as string);
      const toIndex = activeKeys.indexOf(over.id as string);
      if (fromIndex === -1 || toIndex === -1) {
        return;
      }
      const nextActive = arrayMove(activeKeys, fromIndex, toIndex);
      const crossedKeys = ownerItems
        .filter((entry) => entry.crossedOffAt)
        .map((entry) => entry.storageKey);
      reorderItems([...nextActive, ...crossedKeys], activeOwnerId);
    },
    [activeOwnerId, items, reorderItems]
  );

  useEffect(() => {
    void refreshCollaborations();
  }, [isAuthenticated, refreshCollaborations]);

  useEffect(() => {
    if (!externalUpdateNotice) {
      return;
    }
    const listLabel = externalUpdateNotice.isSelf
      ? "your shopping list"
      : `${externalUpdateNotice.ownerLabel}'s list`;
    showToast(`A collaborator updated ${listLabel}.`, "info");
    acknowledgeExternalUpdate();
  }, [acknowledgeExternalUpdate, externalUpdateNotice, showToast]);

  const handleCrossToggle = useCallback(
    (
      item: ShoppingListItem,
      nextCrossed: boolean,
      button?: HTMLButtonElement | null
    ) => {
      const ownerId = item.ownerId;
      setCrossedOff(item.storageKey, nextCrossed, ownerId);
      if (nextCrossed && item.isSelf && isAuthenticated) {
        showToast(`${item.label} checked off. Add to pantry?`, "success", {
          actionLabel: "Add to pantry",
          onClick: () => {
            void addPantryItem({ label: item.label })
              .then(() => showToast(`${item.label} saved to pantry.`))
              .catch((error) =>
                showToast(
                  error instanceof Error
                    ? error.message
                    : "Unable to save pantry item.",
                  "error"
                )
              );
          },
        });
      }
      if (!nextCrossed && button) {
        window.requestAnimationFrame(() => {
          const row = Array.from(
            document.querySelectorAll<HTMLElement>("[data-item-highlight-key]")
          ).find((element) =>
            element.dataset.itemHighlightKey === `${ownerId}::${item.storageKey}`
          );
          row?.querySelector("button")?.focus({ preventScroll: true });
        });
      }
    },
    [
      addPantryItem,
      isAuthenticated,
      setCrossedOff,
      showToast,
    ]
  );

  const orderSnapshotRef = useRef<Map<string, Map<string, string[]>>>(
    new Map()
  );

  const flushPendingOrderRestores = useCallback(() => {
    const pendingEntries = Array.from(
      pendingOrderRestoresRef.current.entries()
    );
    pendingEntries.forEach(([ownerId, entries]) => {
      if (!entries.size) {
        pendingOrderRestoresRef.current.delete(ownerId);
        return;
      }
      const ownerKeys = new Set(
        itemsRef.current
          .filter((candidate) => candidate.ownerId === ownerId)
          .map((candidate) => candidate.storageKey)
      );
      const entryList = Array.from(entries.entries());
      entryList.forEach(([key, payload]) => {
        if (ownerKeys.has(key)) {
          entries.delete(key);
          if (!entries.size) {
            pendingOrderRestoresRef.current.delete(ownerId);
          }
          reorderItems(payload.snapshot, ownerId);
          return;
        }
        if (payload.attempts + 1 >= MAX_ORDER_RESTORE_ATTEMPTS) {
          entries.delete(key);
          if (!entries.size) {
            pendingOrderRestoresRef.current.delete(ownerId);
          }
          return;
        }
        payload.attempts += 1;
      });
    });
  }, [reorderItems]);

  useEffect(() => {
    flushPendingOrderRestores();
  }, [flushPendingOrderRestores, items]);

  const queueOrderRestore = useCallback(
    (ownerId: string, key: string, snapshot: string[]) => {
      if (!snapshot.length) {
        return;
      }
      const entries = pendingOrderRestoresRef.current.get(ownerId) ?? new Map();
      entries.set(key, { snapshot, attempts: 0 });
      pendingOrderRestoresRef.current.set(ownerId, entries);
      flushPendingOrderRestores();
    },
    [flushPendingOrderRestores]
  );

  const captureOwnerOrder = useCallback((ownerId: string, key: string) => {
    if (!key) {
      return;
    }
    const snapshots = orderSnapshotRef.current.get(ownerId) ?? new Map();
    const ownerItems = itemsRef.current
      .filter((candidate) => candidate.ownerId === ownerId)
      .map((candidate) => candidate.storageKey);
    snapshots.set(key, ownerItems);
    orderSnapshotRef.current.set(ownerId, snapshots);
  }, []);

  const restoreOwnerOrder = useCallback(
    (ownerId: string, key: string) => {
      if (!key) {
        return;
      }
      const snapshots = orderSnapshotRef.current.get(ownerId);
      if (!snapshots) {
        return;
      }
      const snapshot = snapshots.get(key);
      snapshots.delete(key);
      if (!snapshots.size) {
        orderSnapshotRef.current.delete(ownerId);
      }
      if (!snapshot?.length) {
        return;
      }
      queueOrderRestore(ownerId, key, snapshot);
    },
    [queueOrderRestore]
  );

  const handleDeleteItem = useCallback(
    (item: ShoppingListItem, part?: ShoppingListItem["quantities"][number]) => {
      const { ownerId, storageKey, label } = item;
      const entries = getEntriesForItem(storageKey, ownerId) ?? [];
      const removed = part ? quantityGroups(entries).get(part.group) : entries;
      if (!removed?.length && part) return;
      const removesRow = !part || item.quantities.length === 1;
      if (removesRow) captureOwnerOrder(ownerId, storageKey);
      const undoIngredients = removed?.length
        ? entriesToUndoIngredients(label, removed)
        : fallbackUndoIngredient(item);
      removeItem(storageKey, ownerId, part?.group);
      const message = removesRow ? `${label} removed` : `Removed ${displayShoppingQuantity(part.unitSummary).summary} from ${label}`;
      showToast(message, "info", {
        actionLabel: "Undo",
        onClick: () => {
          addItems(
            undoIngredients,
            ownerId,
            { ignorePantry: true, restoreMeasurement: Boolean(part) }
          );
          if (removesRow) {
            if (part && item.crossedOffAt != null) setCrossedOff(storageKey, true, ownerId);
            restoreOwnerOrder(ownerId, storageKey);
          }
        },
      });
    },
    [
      addItems,
      captureOwnerOrder,
      getEntriesForItem,
      removeItem,
      restoreOwnerOrder,
      setCrossedOff,
      showToast,
    ]
  );

  const handleRequestClear = useCallback(() => {
    setIsConfirmingClear(true);
  }, []);

  const handleCancelClear = useCallback(() => {
    setIsConfirmingClear(false);
  }, []);

  const handleConfirmClear = useCallback(() => {
    clearList(activeOwnerId ?? undefined);
    setIsConfirmingClear(false);
  }, [activeOwnerId, clearList]);

  const handleQuickAddChange = useCallback(
    (value: string) => {
      setQuickAddDraft(value);
      if (quickAddError) {
        setQuickAddError(null);
      }
    },
    [quickAddError]
  );

  const handleQuickAddSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const trimmed = quickAddDraft.trim();
      if (!trimmed) {
        setQuickAddError("Enter an item to add");
        return;
      }
      if (!activeOwnerId) {
        setQuickAddError("Select a shopping list first");
        return;
      }
      const result = addItems([{ value: trimmed }], activeOwnerId, {
        position: "start",
        highlightAdded: true,
      });
      const notices = [
        result.restoredLabels.length
          ? `Moved ${result.restoredLabels.join(", ")} from Completed back to your shopping list`
          : "",
        result.alreadyListedLabels.length
          ? `Already on the list as listed: ${result.alreadyListedLabels.join(", ")}`
          : "",
      ].filter(Boolean);
      if (notices.length) {
        showToast(`${notices.join(". ")}.`, "info");
      }
      setQuickAddDraft("");
      quickAddInputRef.current?.focus({ preventScroll: true });
      setQuickAddError(null);
    },
    [activeOwnerId, addItems, quickAddDraft, showToast]
  );

  const handlePantrySubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const trimmed = pantryDraft.trim();
      if (!trimmed) {
        setPantryError("Enter a pantry staple");
        return;
      }
      setIsPantrySaving(true);
      try {
        await addPantryItem({ label: trimmed });
        setPantryDraft("");
        setPantryError(null);
        showToast("Saved to pantry.");
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unable to save pantry item.";
        setPantryError(message);
      } finally {
        setIsPantrySaving(false);
      }
    },
    [addPantryItem, pantryDraft, showToast]
  );

  const handlePantryRemove = useCallback(
    async (itemId: string, label: string) => {
      setRemovingPantryId(itemId);
      try {
        await removePantryItem(itemId);
        showToast(`${label} removed from pantry.`);
      } catch (error) {
        showToast(
          error instanceof Error
            ? error.message
            : "Unable to remove pantry item.",
          "error"
        );
      } finally {
        setRemovingPantryId(null);
      }
    },
    [removePantryItem, showToast]
  );

  const handleRefreshPantry = useCallback(async () => {
    if (!isAuthenticated) {
      return;
    }
    try {
      await refreshPantry();
      showToast("Pantry updated.");
    } catch (error) {
      showToast(
        error instanceof Error
          ? error.message
          : "Unable to refresh pantry right now.",
        "error"
      );
    }
  }, [isAuthenticated, refreshPantry, showToast]);

  const resetSwipePreview = useCallback(() => {
    swipeSessionRef.current = null;
    setSwipePreview({ key: null, deltaX: 0, isActive: false });
  }, []);

  const handleSwipeStart = useCallback(
    (event: TouchEvent<HTMLDivElement>, item: ShoppingListItem) => {
      if (event.touches.length !== 1) {
        return;
      }
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest(INTERACTIVE_SWIPE_SELECTOR) &&
        !target.closest("[data-item-label]")
      ) {
        return;
      }
      const touch = event.touches[0];
      swipeSessionRef.current = {
        key: item.storageKey,
        startX: touch.clientX,
        startY: touch.clientY,
        deltaX: 0,
        direction: "pending",
      };
      setSwipePreview({ key: item.storageKey, deltaX: 0, isActive: true });
    },
    []
  );

  const handleSwipeMove = useCallback(
    (event: TouchEvent<HTMLDivElement>, item: ShoppingListItem) => {
      const session = swipeSessionRef.current;
      if (!session || session.key !== item.storageKey) {
        return;
      }
      if (event.touches.length !== 1) {
        resetSwipePreview();
        return;
      }
      const touch = event.touches[0];
      const deltaX = touch.clientX - session.startX;
      const deltaY = touch.clientY - session.startY;

      if (session.direction === "pending") {
        if (Math.abs(deltaX) < 6 && Math.abs(deltaY) < 6) {
          return;
        }
        if (Math.abs(deltaY) > Math.abs(deltaX)) {
          resetSwipePreview();
          return;
        }
        session.direction = "horizontal";
      }

      if (session.direction !== "horizontal") {
        return;
      }

      if (event.cancelable) {
        event.preventDefault();
      }
      const clamped = clamp(deltaX, -SWIPE_MAX_OFFSET, SWIPE_MAX_OFFSET);
      session.deltaX = clamped;
      setSwipePreview({ key: session.key, deltaX: clamped, isActive: true });
    },
    [resetSwipePreview]
  );

  const finalizeSwipe = useCallback(
    (item: ShoppingListItem, shouldCancel?: boolean) => {
      const session = swipeSessionRef.current;
      const isActiveSession = Boolean(
        session && session.key === item.storageKey
      );
      const deltaX = isActiveSession ? session!.deltaX : 0;
      const direction = isActiveSession ? session!.direction : "pending";
      resetSwipePreview();
      if (!isActiveSession || shouldCancel || direction !== "horizontal") {
        return;
      }
      if (deltaX <= -SWIPE_TRIGGER_THRESHOLD) {
        handleDeleteItem(item);
      } else if (deltaX >= SWIPE_TRIGGER_THRESHOLD) {
        const isCurrentlyCrossed = Boolean(item.crossedOffAt);
        handleCrossToggle(item, !isCurrentlyCrossed);
      }
    },
    [handleCrossToggle, handleDeleteItem, resetSwipePreview]
  );

  const handleSwipeEnd = useCallback(
    (item: ShoppingListItem) => finalizeSwipe(item, false),
    [finalizeSwipe]
  );

  const handleSwipeCancel = useCallback(
    (item: ShoppingListItem) => finalizeSwipe(item, true),
    [finalizeSwipe]
  );

  useEffect(() => {
    setHasHydrated(true);
  }, []);

  const heroStatusText = useMemo(() => {
    if (!hasHydrated) {
      return "Loading your list…";
    }
    if (emptyState) {
      return "No items queued yet.";
    }
    return `${readyItemsCount} item${readyItemsCount === 1 ? "" : "s"} ready to shop.`;
  }, [emptyState, hasHydrated, readyItemsCount]);

  const rawItems = useMemo(
    () => (hasHydrated ? items : []),
    [hasHydrated, items]
  );

  const displayItems = useMemo(() => {
    if (!hasHydrated) {
      return rawItems;
    }
    return rawItems
      .map((item, index) => ({
        item,
        index,
        crossedAt: item.crossedOffAt ?? null,
      }))
      .sort((a, b) => {
        const aCrossed = a.crossedAt !== null;
        const bCrossed = b.crossedAt !== null;
        if (aCrossed && bCrossed) {
          if (a.crossedAt === b.crossedAt) {
            return a.index - b.index;
          }
          return (b.crossedAt ?? 0) - (a.crossedAt ?? 0);
        }
        if (aCrossed || bCrossed) {
          return aCrossed ? 1 : -1;
        }
        return a.index - b.index;
      })
      .map((entry) => entry.item);
  }, [hasHydrated, rawItems]);

  const completedItemsCount = useMemo(
    () => displayItems.filter((item) => Boolean(item.crossedOffAt)).length,
    [displayItems]
  );
  const hasCompletedItems = completedItemsCount > 0;

  const renderEmptyState = hasHydrated ? rawItems.length === 0 : true;
  const showEmptyState = renderEmptyState && !isSyncing;
  const clearButtonDisabled =
    !hasHydrated || renderEmptyState || isSyncing || !activeOwnerId;
  const renderListItem = (item: ShoppingListItem) => {
    const layoutKey = `${item.ownerId}:${item.storageKey}`;
    const isCrossed = Boolean(item.crossedOffAt);
    const isSwipeTarget = swipePreview.key === item.storageKey;
    const isItemHighlighted = highlightedItemKeys.includes(
      `${item.ownerId}::${item.storageKey}`
    );
    const isQuantityHighlighted = highlightedQuantityKeys.includes(
      `${item.ownerId}::${item.storageKey}`
    );
    const swipeOffset = clamp(
      isSwipeTarget ? swipePreview.deltaX : 0,
      -SWIPE_MAX_OFFSET,
      SWIPE_MAX_OFFSET
    );
    const isSwipeActive = isSwipeTarget && swipePreview.isActive;
    const swipeBackdropVisible =
      isSwipeTarget && Math.abs(swipePreview.deltaX) > 4;

    const renderCard = (
      dragHandleProps: SortableRenderProps["dragHandleProps"] = null,
      isDragging = false
    ) => {
      const cardClasses = `flex select-none items-center gap-1 rounded-xl border px-1.5 py-1 sm:gap-2 sm:px-3 text-sm shadow-sm transition-all duration-300 ease-out ${
        isDragging
          ? "border-rose-200 bg-rose-50/90 opacity-80 ring-2 ring-rose-100"
          : isCrossed
          ? "border-slate-100 bg-white/80 opacity-70"
          : "border-sky-100 bg-gradient-to-br from-white via-sky-50/80 to-white hover:shadow-md"
      }`;
      const resolvedHandleProps = (() => {
        if (!dragHandleProps) {
          return null;
        }
        const { style: handleStyle, ...rest } = dragHandleProps as {
          style?: CSSProperties;
        };
        return {
          ...rest,
          style: { ...(handleStyle ?? {}), touchAction: "none" },
        } as Record<string, unknown>;
      })();

      return (
        <>
          <div
            className={`pointer-events-none absolute inset-0 flex select-none items-center rounded-[32px] bg-gradient-to-r from-emerald-50 via-white to-rose-50 px-5 transition-opacity ${
              swipeBackdropVisible ? "opacity-100" : "opacity-0"
            }`}
          >
            <div className="flex flex-1 items-center text-2xl text-emerald-500">
              ✓
            </div>
            <div className="flex flex-1 items-center justify-end text-2xl text-rose-500">
              ✕
            </div>
          </div>
          <div
            className={`${cardClasses} relative z-10 ${
              isItemHighlighted ? "shopping-item-highlight" : ""
            }`}
            data-item-highlight-key={`${item.ownerId}::${item.storageKey}`}
            style={{
              transform: `translateX(${swipeOffset}px)`,
              transition: isSwipeActive ? "none" : "transform 0.2s ease",
              touchAction: isSwipeActive ? "none" : "pan-y",
            }}
            onTouchStart={(event) => handleSwipeStart(event, item)}
            onTouchMove={(event) => handleSwipeMove(event, item)}
            onTouchEnd={() => handleSwipeEnd(item)}
            onTouchCancel={() => handleSwipeCancel(item)}
          >
            <button
              type="button"
              aria-pressed={isCrossed}
              aria-label={
                isCrossed
                  ? `Restore ${item.label} to the active list`
                  : `Cross off ${item.label}`
              }
              onClick={(event) =>
                handleCrossToggle(item, !isCrossed, event.currentTarget)
              }
              className={`flex size-7 shrink-0 items-center justify-center rounded-full border-2 sm:size-9 text-lg font-semibold transition ${
                isCrossed
                  ? "border-emerald-300 bg-emerald-50 text-emerald-600"
                  : "border-slate-300 bg-white text-slate-300 hover:border-emerald-300 hover:text-emerald-500"
              }`}
            >
              <span className={isCrossed ? "opacity-100" : "opacity-0"}>✓</span>
            </button>
            <div className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-1 sm:gap-2">
              <CategoryPicker
                item={item}
                onChange={category => {
                  void updateCategory(item, category).catch(() =>
                    showToast("Could not save the category. Try again.", "error")
                  );
                }}
              />
              <button
                type="button"
                data-item-label
                title={item.label}
                aria-expanded={expandedLabel === layoutKey}
                onClick={event => {
                  const label = event.currentTarget;
                  if (expandedLabel === layoutKey) setExpandedLabel(null);
                  else if (label.scrollWidth > label.clientWidth) setExpandedLabel(layoutKey);
                }}
                className={`min-w-0 flex-1 text-left text-sm font-semibold ${expandedLabel === layoutKey ? "break-words" : "truncate"} ${isCrossed ? "text-slate-400 line-through" : "text-slate-900"}`}
              >
                {item.label}
              </button>
              <QuantityRow
                item={item}
                highlighted={isQuantityHighlighted}
                onRemove={part => handleDeleteItem(item, part)}
                onSave={(value, group) => updateQuantity(item.storageKey, value, group, item.ownerId)}
              />
            </div>
            <div className="flex shrink-0 items-center">
              {!isCrossed && resolvedHandleProps && (
                <button
                  type="button"
                  aria-label={`Reorder ${item.label}`}
                  className="h-10 w-6 sm:w-7 rounded-full text-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                  {...resolvedHandleProps}
                >
                  ⠿
                </button>
              )}
              <button
                type="button"
                onClick={() => handleDeleteItem(item)}
                className="h-10 w-6 sm:w-7 rounded-full text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                aria-label={`Delete ${item.label}`}
              >
                ✕
              </button>
            </div>
          </div>
        </>
      );
    };

    if (isCrossed) {
      return (
        <motion.li
          layout
          layoutId={layoutKey}
          transition={LIST_LAYOUT_TRANSITION}
          initial={false}
          exit={{ opacity: 0, scale: 0.95 }}
          key={item.storageKey}
          className="relative"
        >
          {renderCard()}
        </motion.li>
      );
    }

    return (
      <SortableListItem key={item.storageKey} item={item}>
        {({ ref, style, dragHandleProps, isDragging }) => (
          <motion.li
            layout={!isDragging}
            layoutId={isDragging ? undefined : layoutKey}
            transition={isDragging ? { duration: 0 } : LIST_LAYOUT_TRANSITION}
            initial={false}
            exit={{ opacity: 0, scale: 0.95 }}
            className="relative"
            ref={ref}
            style={style}
          >
            {renderCard(dragHandleProps, isDragging)}
          </motion.li>
        )}
      </SortableListItem>
    );
  };

  const categorizedList = view.categorized ? groupShoppingItems(displayItems, view.order, itemOrder) : null;

  function handleCategoryItemDrop({ active, over }: DragEndEvent) {
    if (!categorizedList || !over || active.id === over.id) return;
    for (const [category, entries] of categorizedList.groups) {
      const keys = entries.map(item => item.storageKey);
      if (keys.includes(String(active.id))) {
        reorderCategoryItems(category, keys, String(active.id), String(over.id));
        return;
      }
    }
  }

  const listElements = (() => {
    const elements: ReactNode[] = [];
    let completedToggleInserted = false;

    let remaining = displayItems;
    if (categorizedList) {
      const { groups, completed } = categorizedList;
      for (const [category, items] of groups) {
        if (!items.length) continue;
        elements.push(
          <li key={`category:${category}`} className="pt-2">
            <CategoryHeading category={category} />
          </li>
        );
        elements.push(
          <SortableContext
            key={`items:${category}`}
            items={items.map(item => item.storageKey)}
            strategy={verticalListSortingStrategy}
          >
            {items.map(renderListItem)}
          </SortableContext>
        );
      }
      remaining = completed;
    }

    remaining.forEach((item) => {
      const isCrossed = Boolean(item.crossedOffAt);
      if (isCrossed && hasCompletedItems && !completedToggleInserted) {
        completedToggleInserted = true;
        elements.push(
          <motion.li
            key="completed-toggle"
            layout
            layoutId="completed-toggle"
            transition={LIST_LAYOUT_TRANSITION}
            className="pt-6"
          >
            <button
              type="button"
              onClick={() => setShowCompleted((prev) => !prev)}
              className="flex w-full items-center justify-between rounded-2xl border border-slate-100 bg-white/80 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.3em] text-slate-500 transition hover:border-slate-200"
            >
              <span>
                {showCompleted ? "Hide" : "Show"} completed (
                {completedItemsCount})
              </span>
              <span className="text-base">{showCompleted ? "-" : "+"}</span>
            </button>
          </motion.li>
        );
      }
      if (isCrossed && !showCompleted) {
        return;
      }
      elements.push(renderListItem(item));
    });

    return elements;
  })();

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-sky-50 to-white px-3 pb-6 text-slate-900 sm:px-4">
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-2 pt-2 sm:gap-3 sm:pt-4">
        <div className="flex h-[calc(100dvh-1rem)] min-h-[22rem] flex-col gap-2 sm:gap-3">
          <AppNav className="!p-3" />
          <header id="shopping-list" className="scroll-mt-24 rounded-2xl border border-white/60 bg-white/85 px-3 py-2 shadow-sm backdrop-blur">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 className="text-lg font-semibold text-slate-900 sm:text-2xl">
                  Shopping list
                </h1>
                <p
                  className="text-xs text-slate-500 sm:text-sm"
                  suppressHydrationWarning
                >
                  {heroStatusText}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1 sm:gap-2">
                <a href="#pantry" className="px-1 py-2 text-xs font-semibold text-slate-600 lg:hidden">
                  Pantry
                </a>
                <Link
                  href="/"
                  className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white/70 px-2 py-2 text-xs font-semibold text-slate-700 transition hover:border-slate-300 sm:text-sm"
                >
                  <span className="max-sm:sr-only">Back to </span>Recipes
                </Link>
                <button
                  type="button"
                  onClick={handleRequestClear}
                  disabled={clearButtonDisabled}
                  className="inline-flex items-center justify-center rounded-2xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-slate-900/25 transition disabled:cursor-not-allowed disabled:bg-slate-400"
                >
                  {isSyncing ? "Syncing…" : "Clear list"}
                </button>
              </div>
            </div>
          </header>
          <section className="min-h-0 flex-1 rounded-3xl border border-white/70 bg-white/90 p-2 max-[359px]:px-1 shadow-xl shadow-slate-200/70 backdrop-blur sm:p-4">
            <div className="grid h-full grid-rows-[100%] lg:grid-rows-[minmax(0,1fr)] lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-8">
              <div className="flex min-h-0 flex-col">
                <form onSubmit={handleQuickAddSubmit}>
                  <div className="flex gap-2">
                    <input
                      ref={quickAddInputRef}
                      aria-label="New item"
                      value={quickAddDraft}
                      onChange={event => handleQuickAddChange(event.target.value)}
                      placeholder="e.g. 2 cups baby spinach"
                      enterKeyHint="done"
                      className="min-w-0 flex-1 rounded-2xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-900 outline-none placeholder:text-sm focus:border-rose-400 focus:ring-2 focus:ring-rose-100"
                    />
                    <button
                      type="submit"
                      disabled={!quickAddDraft.trim() || !activeOwnerId || isSyncing}
                      className="shrink-0 rounded-2xl bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      Add item
                    </button>
                  </div>
                  {quickAddError && (
                    <p role="alert" className="mt-2 text-xs font-semibold text-rose-600">
                      {quickAddError}
                    </p>
                  )}
                </form>
                <div className="mt-2 flex min-h-0 flex-1 flex-col">
                  {showEmptyState ? (
                    <div className="flex flex-col items-center gap-4 overflow-y-auto text-center text-slate-500">
                      <div className="text-6xl">🥕</div>
                      <p className="text-lg font-medium">No items yet.</p>
                      <p>
                        Add an item above or send items from a recipe.
                      </p>
                    </div>
                  ) : isSyncing && renderEmptyState ? (
                    <div className="flex flex-col items-center gap-4 overflow-y-auto text-center text-slate-500">
                      <div className="text-6xl animate-pulse">🛒</div>
                      <p className="text-lg font-medium">Syncing your list…</p>
                    </div>
                  ) : (
                    <>
                      <ShoppingSortControls {...view} sensors={sensors} />
                      {!view.editing && (
                        <DndContext
                          sensors={sensors}
                          collisionDetection={closestCenter}
                          onDragEnd={categorizedList ? handleCategoryItemDrop : handleDragEnd}
                        >
                          <SortableContext
                            items={categorizedList ? [] : sortableActiveKeys}
                            strategy={verticalListSortingStrategy}
                          >
                            <div ref={listScrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1 pb-2">
                              <ul className="space-y-1.5">
                                <AnimatePresence key={view.categorized ? "categories" : "custom"} initial={false} mode="sync">
                                  {listElements}
                                </AnimatePresence>
                              </ul>
                            </div>
                          </SortableContext>
                        </DndContext>
                      )}
                    </>
                  )}
                </div>
              </div>
              <aside id="pantry" className="mt-4 rounded-3xl border border-white/70 bg-white/85 p-6 shadow-xl shadow-slate-200/70 backdrop-blur lg:mt-0 lg:overflow-y-auto">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <a href="#shopping-list" className="mb-3 block text-sm font-semibold text-sky-800 lg:hidden">
                      Back to shopping list
                    </a>
                    <p className="text-xs font-semibold uppercase tracking-[0.3em] text-slate-400">
                      Pantry staples
                    </p>
                    <h2 className="mt-1 text-2xl font-semibold text-slate-900">
                      Track what you already own
                    </h2>
                    <p className="mt-2 text-sm text-slate-500">
                      Items saved here stay off your shopping list when you
                      import recipes.
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    {isAuthenticated ? (
                      <button
                        type="button"
                        onClick={handleRefreshPantry}
                        disabled={isPantrySyncing}
                        className="inline-flex items-center rounded-2xl border border-slate-200 bg-white/70 px-4 py-2 text-xs font-semibold text-slate-600 transition hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isPantrySyncing ? "Refreshing…" : "Refresh"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => signIn()}
                        className="inline-flex items-center rounded-2xl border border-slate-200 bg-white/70 px-4 py-2 text-xs font-semibold text-slate-600 transition hover:text-slate-900"
                      >
                        Sign in
                      </button>
                    )}
                  </div>
                </div>
                {isAuthenticated ? (
                  <>
                    {pantryItems.length ? (
                      <ul className="mt-6 space-y-3">
                        {pantryItems.map((item) => (
                          <li
                            key={item.id}
                            className="flex flex-col gap-2 rounded-2xl border border-slate-100 bg-white/80 px-4 py-3 shadow-sm sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div>
                              <p className="text-sm font-semibold text-slate-900">
                                {item.label}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                handlePantryRemove(item.id, item.label)
                              }
                              disabled={removingPantryId === item.id}
                              className="inline-flex items-center justify-center rounded-2xl border border-rose-200 px-4 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 disabled:cursor-wait disabled:opacity-70"
                            >
                              {removingPantryId === item.id
                                ? "Removing…"
                                : "Remove"}
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-6 rounded-2xl border border-dashed border-slate-200 bg-white/70 px-4 py-5 text-sm text-slate-500">
                        No pantry staples yet. Check off items or add one
                        below to start keeping your inventory in sync.
                      </p>
                    )}
                    <form
                      className="mt-6 flex flex-col gap-3 sm:flex-row"
                      onSubmit={handlePantrySubmit}
                    >
                      <div className="flex-1">
                        <label className="sr-only" htmlFor="pantry-add-input">
                          Add pantry staple
                        </label>
                        <input
                          id="pantry-add-input"
                          type="text"
                          value={pantryDraft}
                          onChange={(event) => {
                            setPantryDraft(event.target.value);
                            if (pantryError) {
                              setPantryError(null);
                            }
                          }}
                          placeholder="E.g. Bell Peppers"
                          className="w-full rounded-2xl border border-slate-200 bg-white/70 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-emerald-400 focus:ring-4 focus:ring-emerald-50"
                        />
                        {pantryError && (
                          <p className="mt-1 text-xs font-semibold text-rose-600">
                            {pantryError}
                          </p>
                        )}
                      </div>
                      <button
                        type="submit"
                        disabled={isPantrySaving}
                        className="inline-flex items-center justify-center rounded-2xl bg-emerald-500 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-emerald-200/70 transition hover:scale-[1.01] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isPantrySaving ? "Saving…" : "Save staple"}
                      </button>
                    </form>
                  </>
                ) : (
                  <p className="mt-6 rounded-2xl border border-dashed border-slate-200 bg-white/70 px-4 py-5 text-sm text-slate-500">
                    Sign in to sync your list and keep a pantry inventory so recipes automatically
                    skip your staples.
                  </p>
                )}
              </aside>
            </div>
          </section>
        </div>
        {isConfirmingClear && (
          <div className="fixed inset-0 z-60 flex items-center justify-center px-4 py-6">
            <button
              type="button"
              aria-label="Cancel clearing list"
              className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
              onClick={handleCancelClear}
            />
            <div className="relative z-10 w-full max-w-md rounded-3xl border border-white/40 bg-white/95 p-6 text-slate-900 shadow-2xl shadow-rose-200/70">
              <p className="text-xs font-semibold uppercase tracking-[0.3em] text-slate-400">
                Clear list
              </p>
              <p className="mt-2 text-lg font-semibold text-slate-900">
                Remove every item?
              </p>
              <p className="mt-1 text-sm text-slate-500">
                This action removes all items from the active shopping list.
              </p>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={handleCancelClear}
                  className="w-full rounded-2xl border border-slate-200 px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-slate-600 transition hover:border-slate-300 sm:w-auto"
                >
                  Keep list
                </button>
                <button
                  type="button"
                  onClick={handleConfirmClear}
                  className="w-full rounded-2xl bg-rose-500 px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-white shadow-lg shadow-rose-200/70 transition hover:bg-rose-600 sm:w-auto"
                >
                  Yes, clear it
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
