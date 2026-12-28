"use client";

import { isCategory, readCategoryPreferences, setCategory, type ShoppingCategory, type CategoryPreferences } from "@/lib/shopping-list-categories";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { changedShoppingItems } from "@/lib/shopping-list-highlights";
import { ShoppingListSync } from "@/lib/shopping-list-sync";
import { matchPantry, pantryLookup } from "@/lib/pantry-matching";
import { useSession } from "next-auth/react";

import {
  addIngredientsToState,
  removeItemFromState,
  setCrossedOffFlag,
  collectSourceTitles,
  IncomingIngredient,
  QuantityEntry,
  ShoppingListItem,
  ShoppingListState,
  normalizeLabel,
  normalizeMeasureText,
  parseIngredient,
  shoppingQuantityParts,
  applyQuantityOverrideToState,
} from "@/lib/shopping-list";

const STORAGE_KEY = "recipe-organizer-shopping-list";
const SELECTED_OWNER_STORAGE_KEY = "recipe-organizer-active-shopping-list";
const LOCAL_OWNER_LABEL_STORAGE_KEY = "recipe-organizer-local-list-label";
const REMOTE_LIST_CACHE_KEY = "recipe-organizer-remote-shopping-lists";
const OFFLINE_MUTATION_CACHE_KEY = "recipe-organizer-offline-mutations";
const SHOPPING_LIST_QUEUE_MESSAGE = "SHOPPING_LIST_QUEUE_UPDATE";
const SHOPPING_LIST_SYNC_COMPLETE_MESSAGE = "SHOPPING_LIST_SYNC_COMPLETED";
const SHOPPING_LIST_SYNC_TAG = "shopping-list-offline-sync";

const getSelectedOwnerStorageKey = (userId: string | null) =>
  `${SELECTED_OWNER_STORAGE_KEY}:${userId ?? "guest"}`;

type ShoppingListContextValue = {
  items: ShoppingListItem[];
  lists: ShoppingListListMeta[];
  selectedListId: string | null;
  selectList: (ownerId: string) => void;
  renameList: (ownerId: string, nextLabel: string) => Promise<void>;
  addItems: (
    items: IncomingIngredient[],
    ownerId?: string,
    options?: AddItemsOptions
  ) => AddItemsResult;
  removeItem: (key: string, ownerId?: string, group?: string) => void;
  clearList: (ownerId?: string) => void;
  reorderItems: (keys: string[], ownerId?: string) => void;
  setCrossedOff: (key: string, crossed: boolean, ownerId?: string) => void;
  getEntriesForItem: (key: string, ownerId?: string) => QuantityEntry[] | null;
  updateCategory: (item: ShoppingListItem, category: ShoppingCategory | null) => Promise<void>;
  updateQuantity: (
    key: string,
    quantityText: string,
    group: string,
    ownerId?: string
  ) => Promise<void>;
  highlightedQuantityKeys: string[];
  clearQuantityHighlights: (keys: string[]) => void;
  highlightedItemKeys: string[];
  clearItemHighlights: (keys: string[]) => void;
  totalItems: number;
  isSyncing: boolean;
  isRemote: boolean;
  externalUpdateNotice: ExternalListUpdateNotice | null;
  acknowledgeExternalUpdate: () => void;
  refreshCollaborativeLists: () => Promise<void>;
  hasLoadedStoredSelection: boolean;
  pantryItems: PantryItemRecord[];
  isPantrySyncing: boolean;
  addPantryItem: (input: PantryItemInput) => Promise<PantryItemRecord>;
  removePantryItem: (id: string) => Promise<void>;
  refreshPantry: () => Promise<void>;
};

type AddItemsOptions = {
  position?: "start" | "end";
  ignorePantry?: boolean;
  restoreMeasurement?: boolean;
  highlightAdded?: boolean;
};

type AddItemsResult = {
  addedCount: number;
  skippedLabels: string[];
  skippedIngredients: SkippedIngredient[];
  alreadyListedLabels: string[];
  restoredLabels: string[];
};

type SkippedIngredient = {
  label: string;
  ingredient: IncomingIngredient;
};


type OwnerListState = {
  categoryPreferences?: CategoryPreferences;
  ownerId: string;
  ownerLabel: string;
  ownerDisplayName: string;
  isSelf: boolean;
  state: ShoppingListState;
};

type ExternalListUpdateNotice = {
  ownerId: string;
  ownerLabel: string;
  isSelf: boolean;
};

type OfflineMutation = { mutationId?: string } & (
  | {
      kind: "ADD_ITEMS";
      ownerId: string;
      ingredients: IncomingIngredient[];
      position?: "start" | "end";
      restoreMeasurement?: boolean;
    }
  | { kind: "REMOVE_MEASUREMENT"; ownerId: string; label: string; group: string }
  | { kind: "REMOVE_ITEM"; ownerId: string; label: string }
  | { kind: "CLEAR_LIST"; ownerId: string }
  | { kind: "SET_CATEGORY"; ownerId: string; label: string; category: ShoppingCategory | null }
  | { kind: "REORDER_ITEMS"; ownerId: string; order: string[] }
  | {
      kind: "UPDATE_QUANTITY";
      ownerId: string;
      label: string;
      quantity: string;
      group?: string;
    }
  | {
      kind: "SET_CROSSED_OFF";
      ownerId: string;
      label: string;
      crossedOffAt: number | null;
    }
);

type RemoteMutationResult =
  | { success: true }
  | { success: false; error: Error };

export type ShoppingListListMeta = {
  ownerId: string;
  ownerLabel: string;
  ownerDisplayName: string;
  isSelf: boolean;
  totalItems: number;
};

export type PantryItemRecord = {
  id: string;
  label: string;
  normalizedLabel: string;
  addedAt: number;
  updatedAt: number;
};

type PantryItemInput = {
  label: string;
};

const ShoppingListContext = createContext<ShoppingListContextValue | null>(
  null
);

const createId = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2, 11);

function readStoredState(): ShoppingListState {
  if (typeof window === "undefined") {
    return {};
  }
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return {};
  }
  try {
    return reviveStore(JSON.parse(raw));
  } catch (error) {
    console.warn("Failed to parse shopping list from storage", error);
    return {};
  }
}

const LOCAL_CATEGORY_KEY = "recipe-organizer-local-category-preferences";

function readLocalCategories(): CategoryPreferences {
  if (typeof window === "undefined") return {};
  try {
    const saved = window.localStorage.getItem(LOCAL_CATEGORY_KEY);
    if (saved) return readCategoryPreferences(JSON.parse(saved));
    // Import corrections from the earlier per-item format.
    const previous = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}");
    return readCategoryPreferences(Object.fromEntries(
      Object.entries(previous).map(([key, item]) => [key, (item as { category?: unknown })?.category])
    ));
  } catch {
    return {};
  }
}

const LOCAL_OWNER_ID = "local";
const LOCAL_LIST_LABEL = "This device";
const REMOTE_SYNC_INTERVAL_MS = 12_000;
const MUTATION_NOTICE_GRACE_MS = 10_000;

export function ShoppingListProvider({ children }: { children: ReactNode }) {
  const { data: session, status } = useSession();
  const isAuthenticated = status === "authenticated";
  const currentUserId = session?.user?.id ?? null;
  const derivedSelfDisplayName = useMemo(() => {
    return session?.user?.name?.trim() || session?.user?.email || "You";
  }, [session?.user?.email, session?.user?.name]);
  const derivedSelfLabel = useMemo(() => {
    const customLabel = session?.user?.shoppingListLabel?.trim();
    if (customLabel) {
      return customLabel;
    }
    return session?.user?.name || session?.user?.email || "Your list";
  }, [
    session?.user?.email,
    session?.user?.name,
    session?.user?.shoppingListLabel,
  ]);
  const [selfListLabel, setSelfListLabel] = useState(derivedSelfLabel);
  useEffect(() => {
    setSelfListLabel(derivedSelfLabel);
  }, [derivedSelfLabel]);
  const [localCategories, setLocalCategories] = useState(readLocalCategories);
  const [localStore, setLocalStore] = useState<ShoppingListState>(() =>
    readStoredState()
  );
  const [highlightedQuantityKeys, setHighlightedQuantityKeys] = useState<
    string[]
  >([]);
  const [highlightedItemKeys, setHighlightedItemKeys] = useState<string[]>([]);
  const queueQuantityHighlights = useCallback(
    (ownerId: string, keys: string[]) => {
      if (!keys.length) {
        return;
      }
      const scopedKeys = keys.map((key) => `${ownerId}::${key}`);
      setHighlightedQuantityKeys((current) =>
        Array.from(new Set([...current, ...scopedKeys]))
      );
    },
    []
  );
  const clearQuantityHighlights = useCallback((keys: string[]) => {
    const toClear = new Set(keys);
    setHighlightedQuantityKeys((current) =>
      current.filter((key) => !toClear.has(key))
    );
  }, []);
  const queueItemHighlights = useCallback(
    (ownerId: string, labels: string[]) => {
      if (!labels.length) return;
      const scopedKeys = labels.map((key) => `${ownerId}::${key}`);
      setHighlightedItemKeys((current) =>
        Array.from(new Set([...current, ...scopedKeys]))
      );
    },
    []
  );
  const clearItemHighlights = useCallback((keys: string[]) => {
    const toClear = new Set(keys);
    setHighlightedItemKeys((current) =>
      current.filter((key) => !toClear.has(key))
    );
  }, []);
  const [localListLabel, setLocalListLabel] = useState(() => {
    if (typeof window === "undefined") {
      return LOCAL_LIST_LABEL;
    }
    const stored = window.localStorage.getItem(LOCAL_OWNER_LABEL_STORAGE_KEY);
    return stored?.trim() || LOCAL_LIST_LABEL;
  });
  const [remoteLists, setRemoteLists] = useState<OwnerListState[]>([]);
  const remoteListsRef = useRef<OwnerListState[]>([]);
  const [pantryItems, setPantryItems] = useState<PantryItemRecord[]>([]);
  const [isPantrySyncing, setIsPantrySyncing] = useState(false);
  const pantryLookupRef = useRef<Set<string>>(new Set());
  const pantryHydratedRef = useRef(false);
  const pantryOwnerIdRef = useRef<string | null>(null);
  const [isRemote, setIsRemote] = useState(false);
  const [hasSyncedRemoteLists, setHasSyncedRemoteLists] = useState(false);
  const [loadingLists, setLoadingLists] = useState(false);
  const [writes, setWrites] = useState(0);
  const isSyncing = loadingLists || writes > 0;
  const [selectedOwnerId, setSelectedOwnerId] = useState<string | null>(null);
  const [hasLoadedStoredSelection, setHasLoadedStoredSelection] =
    useState(false);
  const [isClientOnline, setIsClientOnline] = useState(true);
  const [externalUpdateNotice, setExternalUpdateNotice] =
    useState<ExternalListUpdateNotice | null>(null);
  const listSignatureRef = useRef<Map<string, string>>(new Map());
  const [sync] = useState(() => new ShoppingListSync());
  const flushingOffline = useRef(false);
  const recentMutationRef = useRef<Map<string, number>>(new Map());
  const hasPrimedListSignaturesRef = useRef(false);
  const offlineMutationsRef = useRef<OfflineMutation[]>([]);
  const offlineQueueHydratedRef = useRef(false);
  const persistedOwnerIdRef = useRef<string | null>(null);

  const commitRemoteLists = useCallback(
    (
      next: OwnerListState[] | ((current: OwnerListState[]) => OwnerListState[])
    ) => {
      const current = remoteListsRef.current;
      const resolved = typeof next === "function" ? next(current) : next;
      if (resolved === current) return;
      // Offline callers need the mutation result before React's next render.
      remoteListsRef.current = resolved;
      setRemoteLists(resolved);
      if (isAuthenticated) persistRemoteListCache(resolved);
    },
    [isAuthenticated]
  );

  useEffect(() => {
    pantryLookupRef.current = pantryLookup(pantryItems);
  }, [pantryItems]);

  useEffect(() => {
    if (isAuthenticated) {
      return;
    }
    pantryHydratedRef.current = false;
    pantryLookupRef.current = new Set();
    pantryOwnerIdRef.current = null;
    setPantryItems([]);
  }, [isAuthenticated]);

  useEffect(() => {
    pantryHydratedRef.current = false;
  }, [currentUserId]);

  const syncOfflineQueueWithWorker = useCallback(
    async (mutations: OfflineMutation[]) => {
      if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
        return;
      }
      try {
        const registration = await navigator.serviceWorker.ready;
        registration.active?.postMessage({
          type: SHOPPING_LIST_QUEUE_MESSAGE,
          payload: { mutations },
        });
        if (mutations.length) {
          const syncManager = (
            registration as ServiceWorkerRegistration & {
              sync?: { register: (tag: string) => Promise<void> };
            }
          ).sync;
          if (syncManager) {
            try {
              await syncManager.register(SHOPPING_LIST_SYNC_TAG);
            } catch (error) {
              console.warn(
                "Shopping list background sync registration failed",
                error
              );
            }
          }
        }
      } catch (error) {
        console.warn("Shopping list service worker unavailable", error);
      }
    },
    []
  );

  const updateOfflineQueue = useCallback(
    (mutations: OfflineMutation[]) => {
      offlineMutationsRef.current = mutations;
      if (offlineQueueHydratedRef.current) {
        persistOfflineMutationCache(mutations);
      }
      void syncOfflineQueueWithWorker(mutations);
    },
    [syncOfflineQueueWithWorker]
  );

  useEffect(() => {
    if (typeof window === "undefined" || isAuthenticated) {
      return;
    }
    window.localStorage.setItem(LOCAL_OWNER_LABEL_STORAGE_KEY, localListLabel);
  }, [isAuthenticated, localListLabel]);

  const fetchRemoteLists = useCallback(async () => {
    const response = await fetch("/api/shopping-list", { cache: "no-store" });
    const body = (await response.json().catch(() => null)) as {
      lists?: {
        ownerId: string;
        ownerLabel: string;
        ownerDisplayName?: string | null;
        isSelf: boolean;
        state: ShoppingListState;
        categoryPreferences?: unknown;
      }[];
      error?: string;
    } | null;
    if (!response.ok || !Array.isArray(body?.lists)) {
      throw new Error(body?.error ?? "Failed to load shopping list");
    }
    return body.lists.map((list) => ({
      ownerId: list.ownerId,
      ownerLabel: list.ownerLabel,
      ownerDisplayName:
        list.ownerDisplayName?.trim() ||
        (list.isSelf ? derivedSelfDisplayName : "Shared list owner"),
      isSelf: list.isSelf,
      state: reviveStore(list.state),
      categoryPreferences: readCategoryPreferences(list.categoryPreferences),
    }));
  }, [derivedSelfDisplayName]);

  const refreshPantry = useCallback(async () => {
    const ownerId = pantryOwnerIdRef.current;
    if (!isAuthenticated || !ownerId) {
      return;
    }
    pantryHydratedRef.current = true;
    setIsPantrySyncing(true);
    try {
      const response = await fetch(
        `/api/pantry?ownerId=${encodeURIComponent(ownerId)}`,
        { cache: "no-store" }
      );
      const body = (await response.json().catch(() => null)) as {
        items?: PantryApiItem[];
        error?: string;
      } | null;
      if (!response.ok || !Array.isArray(body?.items)) {
        throw new Error(body?.error ?? "Failed to load pantry");
      }
      if (pantryOwnerIdRef.current !== ownerId) return;
      const mapped = sortPantryRecords(body.items.map(mapPantryApiItem));
      // A recipe may be added immediately after awaiting this refresh.
      pantryLookupRef.current = pantryLookup(mapped);
      setPantryItems(mapped);
    } catch (error) {
      console.error("Failed to load pantry items", error);
      throw error instanceof Error
        ? error
        : new Error("Failed to load pantry items");
    } finally {
      setIsPantrySyncing(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated || !pantryOwnerIdRef.current) {
      return;
    }
    if (pantryHydratedRef.current) {
      return;
    }
    pantryHydratedRef.current = true;
    void refreshPantry().catch(() => undefined);
  }, [isAuthenticated, refreshPantry]);

  const addPantryItem = useCallback(
    async (input: PantryItemInput): Promise<PantryItemRecord> => {
      const ownerId = pantryOwnerIdRef.current;
      if (!isAuthenticated || !ownerId) {
        throw new Error("Sign in to save pantry items.");
      }
      const trimmedLabel = input.label.trim();
      if (!trimmedLabel) {
        throw new Error("Enter an item name.");
      }
      const response = await fetch("/api/pantry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: trimmedLabel, ownerId }),
      });
      const payload = (await response.json().catch(() => null)) as {
        item?: PantryApiItem;
        error?: string;
      } | null;
      if (!response.ok || !payload?.item) {
        throw new Error(payload?.error ?? "Unable to save pantry item.");
      }
      const record = mapPantryApiItem(payload.item);
      setPantryItems((current) => {
        const next = current.filter((item) => item.id !== record.id);
        next.push(record);
        return sortPantryRecords(next);
      });
      return record;
    },
    [isAuthenticated]
  );

  const removePantryItem = useCallback(
    async (id: string) => {
      const ownerId = pantryOwnerIdRef.current;
      if (!isAuthenticated || !ownerId) {
        throw new Error("Sign in to edit your pantry.");
      }
      if (!id) {
        throw new Error("Missing pantry item identifier.");
      }
      const response = await fetch(
        `/api/pantry?id=${encodeURIComponent(id)}&ownerId=${encodeURIComponent(
          ownerId
        )}`,
        {
          method: "DELETE",
        }
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!response.ok) {
        throw new Error(payload?.error ?? "Unable to remove pantry item.");
      }
      setPantryItems((current) =>
        current.filter((existing) => existing.id !== id)
      );
    },
    [isAuthenticated]
  );

  const acknowledgeExternalUpdate = useCallback(() => {
    setExternalUpdateNotice(null);
  }, []);

  const recordRecentMutation = useCallback((ownerId?: string | null) => {
    if (!ownerId) {
      return;
    }
    recentMutationRef.current.set(ownerId, Date.now());
  }, []);

  const hasRecentMutation = useCallback((ownerId: string) => {
    const timestamp = recentMutationRef.current.get(ownerId);
    if (!timestamp) {
      return false;
    }
    if (Date.now() - timestamp > MUTATION_NOTICE_GRACE_MS) {
      recentMutationRef.current.delete(ownerId);
      return false;
    }
    return true;
  }, []);

  const evaluateRemoteListChanges = useCallback(
    (lists: OwnerListState[], options?: { prime?: boolean }) => {
      if (!isAuthenticated) {
        listSignatureRef.current.clear();
        hasPrimedListSignaturesRef.current = false;
        setExternalUpdateNotice(null);
        return;
      }
      const prime = options?.prime ?? !hasPrimedListSignaturesRef.current;
      const signatures = listSignatureRef.current;
      const seen = new Set<string>();

      lists.forEach((list) => {
        seen.add(list.ownerId);
        const signature = serializeListState(list.state);
        const previous = signatures.get(list.ownerId);
        signatures.set(list.ownerId, signature);
        if (prime || !previous || previous === signature) {
          return;
        }
        if (sync.isPending(list.ownerId) || hasRecentMutation(list.ownerId)) {
          return;
        }
        setExternalUpdateNotice({
          ownerId: list.ownerId,
          ownerLabel: list.ownerLabel,
          isSelf: list.isSelf,
        });
      });

      Array.from(signatures.keys()).forEach((ownerId) => {
        if (!seen.has(ownerId)) {
          signatures.delete(ownerId);
        }
      });

      if (prime && lists.length) {
        hasPrimedListSignaturesRef.current = true;
      }
    },
    [hasRecentMutation, isAuthenticated, sync]
  );

  useEffect(() => {
    if (status === "loading") return;
    if (!isAuthenticated) {
      offlineQueueHydratedRef.current = false;
      updateOfflineQueue([]);
      clearOfflineMutationCache();
      clearRemoteListCache();
      return;
    }
    const cachedLists = readRemoteListCache();
    if (cachedLists.length) {
      commitRemoteLists(cachedLists);
      setIsRemote(true);
      evaluateRemoteListChanges(cachedLists, { prime: true });
    }
    offlineMutationsRef.current = readOfflineMutationCache();
    offlineQueueHydratedRef.current = true;
  }, [
    commitRemoteLists,
    evaluateRemoteListChanges,
    isAuthenticated,
    status,
    updateOfflineQueue,
  ]);

  useEffect(() => () => sync.invalidateReads(), [sync, currentUserId, isClientOnline]);

  const refreshCollaborativeLists = useCallback(async () => {
    if (!isAuthenticated || !isClientOnline || !navigator.onLine) return;
    const merge = sync.startRead();
    try {
      const lists = await fetchRemoteLists();
      const previous = remoteListsRef.current;
      const merged = merge(lists, previous, offlineMutationsRef.current);
      if (!merged) return;
      // A first-time owner can be viewing the default list before selecting one.
      const active = previous.find((list) => list.ownerId === persistedOwnerIdRef.current)
        ?? previous[0];
      const updated = merged.find((list) => list.ownerId === active?.ownerId);
      if (active && updated && active.state !== updated.state) {
        // Compare with the optimistic display so a write acknowledgement does
        // not hide a collaborator's edit made during the same refresh cycle.
        const changes = changedShoppingItems(active.state, updated.state);
        queueItemHighlights(active.ownerId, changes.rows);
        queueQuantityHighlights(active.ownerId, changes.quantities);
      }
      commitRemoteLists(merged);
      setIsRemote(true);
      setHasSyncedRemoteLists(true);
      setSelectedOwnerId((current) => {
        if (current && merged.some((list) => list.ownerId === current)) return current;
        const preferred = persistedOwnerIdRef.current;
        if (preferred && merged.some((list) => list.ownerId === preferred)) return preferred;
        return merged[0]?.ownerId ?? currentUserId ?? current;
      });
      evaluateRemoteListChanges(merged);
    } catch (error) {
      if (navigator.onLine) console.error("Failed to refresh shopping lists", error);
    }
  }, [commitRemoteLists, currentUserId, evaluateRemoteListChanges, fetchRemoteLists,
      isAuthenticated, isClientOnline, queueItemHighlights, queueQuantityHighlights, sync]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const syncStatus = () => {
      setIsClientOnline(window.navigator.onLine);
    };
    syncStatus();
    window.addEventListener("online", syncStatus);
    window.addEventListener("offline", syncStatus);
    return () => {
      window.removeEventListener("online", syncStatus);
      window.removeEventListener("offline", syncStatus);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") {
      setHasLoadedStoredSelection(true);
      return;
    }
    const storageKey = getSelectedOwnerStorageKey(
      isAuthenticated ? currentUserId : null
    );
    const stored = window.localStorage.getItem(storageKey);
    if (stored) {
      setSelectedOwnerId(stored);
      persistedOwnerIdRef.current = stored;
    } else if (!isAuthenticated) {
      setSelectedOwnerId(LOCAL_OWNER_ID);
      persistedOwnerIdRef.current = LOCAL_OWNER_ID;
    }
    setHasLoadedStoredSelection(true);
  }, [currentUserId, isAuthenticated]);

  useEffect(() => {
    if (status === "loading") {
      return;
    }
    if (!isAuthenticated) {
      setLoadingLists(false);
      setIsRemote(false);
      setHasSyncedRemoteLists(false);
      commitRemoteLists([]);
      setLocalStore(readStoredState());
      setSelectedOwnerId(LOCAL_OWNER_ID);
      persistedOwnerIdRef.current = LOCAL_OWNER_ID;
      listSignatureRef.current.clear();
      hasPrimedListSignaturesRef.current = false;
      setExternalUpdateNotice(null);
      return;
    }
    if (!isClientOnline) {
      setLoadingLists(false);
      return;
    }

    let cancelled = false;
    setLoadingLists(true);
    void refreshCollaborativeLists().finally(() => {
      if (!cancelled) setLoadingLists(false);
    });
    return () => { cancelled = true; };
  }, [commitRemoteLists, isAuthenticated, isClientOnline, refreshCollaborativeLists, status]);

  useEffect(() => {
    if (typeof window === "undefined" || isAuthenticated) return;
    window.localStorage.setItem(LOCAL_CATEGORY_KEY, JSON.stringify(localCategories));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(localStore));
  }, [localStore, localCategories, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated || !isClientOnline) {
      return;
    }
    const refresh = () => { void refreshCollaborativeLists(); };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const interval = window.setInterval(refresh, REMOTE_SYNC_INTERVAL_MS);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", handleVisibility);
    const source = typeof EventSource === "undefined" ? null : new EventSource("/api/live");
    if (source) source.onmessage = refresh;
    return () => {
      source?.close();
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [isAuthenticated, isClientOnline, refreshCollaborativeLists]);

  const queueOfflineMutation = useCallback(
    (mutation: OfflineMutation) => {
      updateOfflineQueue([
        ...offlineMutationsRef.current,
        { ...mutation, mutationId: mutation.mutationId ?? createId() },
      ]);
    },
    [updateOfflineQueue]
  );

  const dispatchRemoteMutationBatch = useCallback(
    async (operations: OfflineMutation[], replay = false): Promise<RemoteMutationResult> => {
      setWrites((count) => count + 1);
      const result = await sync.write(operations, async () => {
        try {
          const response = await fetch("/api/shopping-list/batch", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ operations }),
          });
          if (!response.ok) {
            const body = (await response.json().catch(() => null)) as {
              error?: string;
            } | null;
            throw new Error(body?.error ?? "Shopping list request failed");
          }
          operations.forEach(({ ownerId }) => recordRecentMutation(ownerId));
          return { success: true } as const;
        } catch (error) {
          if (!replay && !navigator.onLine) {
            operations.forEach(queueOfflineMutation);
            return { success: true } as const;
          }
          console.error("Shopping list sync failed", error);
          return {
            success: false,
            error:
              error instanceof Error
                ? error
                : new Error("Shopping list sync failed"),
          } as const;
        }
      });
      setWrites((count) => count - 1);
      if (result.success) void refreshCollaborativeLists();
      return result;
    },
    [sync, queueOfflineMutation, recordRecentMutation, refreshCollaborativeLists]
  );

  const runRemoteMutation = useCallback(
    (operation: OfflineMutation) =>
      dispatchRemoteMutationBatch([{ ...operation, mutationId: createId() }]),
    [dispatchRemoteMutationBatch]
  );

  const applyOwnerStateMutation = useCallback(
    (
      ownerId: string,
      mutator: (state: ShoppingListState) => ShoppingListState
    ) => {
      let didUpdate = false;
      commitRemoteLists((current) => {
        let found = false;
        let nextLists = current;
        for (let index = 0; index < current.length; index += 1) {
          const list = current[index];
          if (list.ownerId !== ownerId) {
            continue;
          }
          found = true;
          const nextState = mutator(list.state);
          if (nextState === list.state) {
            return current;
          }
          didUpdate = true;
          if (nextLists === current) {
            nextLists = [...current];
          }
          nextLists[index] = { ...list, state: nextState };
          return nextLists;
        }
        if (!found) {
          const fallbackState = mutator({});
          if (!Object.keys(fallbackState).length) {
            return current;
          }
          didUpdate = true;
          const ownerLabel =
            ownerId === currentUserId ? selfListLabel : "Shared list";
          return [
            ...current,
            {
              ownerId,
              ownerLabel,
              ownerDisplayName:
                ownerId === currentUserId
                  ? derivedSelfDisplayName
                  : "Shared list owner",
              isSelf: ownerId === currentUserId,
              state: fallbackState,
            },
          ];
        }
        return current;
      });
      return didUpdate;
    },
    [commitRemoteLists, currentUserId, derivedSelfDisplayName, selfListLabel]
  );

  const acknowledgeOfflineMutations = useCallback((ids: string[]) => {
    const completed = new Set(ids);
    const current = offlineMutationsRef.current;
    const remaining = current.filter(
      (entry) => !entry.mutationId || !completed.has(entry.mutationId)
    );
    if (remaining.length !== current.length) updateOfflineQueue(remaining);
  }, [updateOfflineQueue]);

  const flushOfflineMutations = useCallback(async () => {
    if (flushingOffline.current || !offlineMutationsRef.current.length) return;
    flushingOffline.current = true;
    try {
      // Retain the durable queue until confirmed. A second offline period can
      // append more edits while this batch is in flight.
      const pending = offlineMutationsRef.current;
      const result = await dispatchRemoteMutationBatch(pending, true);
      if (result.success) {
        acknowledgeOfflineMutations(pending.map((entry) => entry.mutationId!));
      }
    } finally {
      flushingOffline.current = false;
    }
  }, [acknowledgeOfflineMutations, dispatchRemoteMutationBatch]);

  useEffect(() => {
    if (!isAuthenticated || !isClientOnline || !navigator.onLine) return;
    void flushOfflineMutations();
  }, [flushOfflineMutations, isAuthenticated, isClientOnline]);

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }
    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type !== SHOPPING_LIST_SYNC_COMPLETE_MESSAGE) {
        return;
      }
      acknowledgeOfflineMutations(event.data.payload?.mutationIds ?? []);
      void refreshCollaborativeLists();
    };
    navigator.serviceWorker.addEventListener("message", handleMessage);
    return () => {
      navigator.serviceWorker.removeEventListener("message", handleMessage);
    };
  }, [acknowledgeOfflineMutations, refreshCollaborativeLists]);

  const resolveOwnerId = useCallback(
    (override?: string | null) => {
      if (!isAuthenticated) {
        return LOCAL_OWNER_ID;
      }
      if (override && override.trim().length) {
        return override.trim();
      }
      return selectedOwnerId ?? currentUserId ?? null;
    },
    [currentUserId, isAuthenticated, selectedOwnerId]
  );

  const filterIngredientsAgainstPantry = useCallback(
    (
      ingredients: IncomingIngredient[],
      ownerId: string | null
    ): {
      filtered: IncomingIngredient[];
      skipped: SkippedIngredient[];
    } => {
      if (
        !ownerId ||
        !pantryOwnerIdRef.current ||
        ownerId !== pantryOwnerIdRef.current ||
        !pantryLookupRef.current.size
      ) {
        return { filtered: ingredients, skipped: [] };
      }
      return matchPantry(ingredients, pantryLookupRef.current);
    },
    []
  );

  const addItems = useCallback(
    (
      ingredients: IncomingIngredient[],
      ownerOverride?: string,
      options?: AddItemsOptions
    ): AddItemsResult => {
      if (!ingredients.length) {
        return {
          addedCount: 0,
          skippedLabels: [],
          skippedIngredients: [],
          alreadyListedLabels: [],
          restoredLabels: [],
        };
      }
      if (!isAuthenticated) {
        const { alreadyListedLabels, restoredLabels, addedKeys } = findAddNoticeLabels(
          localStore,
          ingredients
        );
        queueItemHighlights(LOCAL_OWNER_ID, [
          ...alreadyListedLabels.map(normalizeLabel),
          ...(options?.highlightAdded ? addedKeys : []),
        ]);
        queueQuantityHighlights(
          LOCAL_OWNER_ID,
          findNumericQuantityChangeKeys(localStore, ingredients)
        );
        setLocalStore((current) =>
          addIngredientsToState(current, ingredients, createId, options?.position, options?.restoreMeasurement)
        );
        return {
          addedCount: ingredients.length,
          skippedLabels: [],
          skippedIngredients: [],
          alreadyListedLabels,
          restoredLabels,
        };
      }

      const targetOwnerId = resolveOwnerId(ownerOverride);
      if (!targetOwnerId) {
        console.warn("No shopping list owner available for new items");
        return {
          addedCount: 0,
          skippedLabels: [],
          skippedIngredients: [],
          alreadyListedLabels: [],
          restoredLabels: [],
        };
      }

      if (targetOwnerId === LOCAL_OWNER_ID) {
        const { alreadyListedLabels, restoredLabels, addedKeys } = findAddNoticeLabels(
          localStore,
          ingredients
        );
        queueItemHighlights(targetOwnerId, [
          ...alreadyListedLabels.map(normalizeLabel),
          ...(options?.highlightAdded ? addedKeys : []),
        ]);
        queueQuantityHighlights(
          targetOwnerId,
          findNumericQuantityChangeKeys(localStore, ingredients)
        );
        setLocalStore((current) =>
          addIngredientsToState(current, ingredients, createId, options?.position, options?.restoreMeasurement)
        );
        return {
          addedCount: ingredients.length,
          skippedLabels: [],
          skippedIngredients: [],
          alreadyListedLabels,
          restoredLabels,
        };
      }

      const { filtered, skipped } = options?.ignorePantry
        ? { filtered: ingredients, skipped: [] }
        : filterIngredientsAgainstPantry(ingredients, targetOwnerId);
      const skippedLabels = skipped.map((entry) => entry.label);
      const existingState =
        remoteLists.find((list) => list.ownerId === targetOwnerId)?.state ?? {};
      const { alreadyListedLabels, restoredLabels, addedKeys } = findAddNoticeLabels(
        existingState,
        filtered
      );
      queueItemHighlights(targetOwnerId, [
        ...alreadyListedLabels.map(normalizeLabel),
        ...(options?.highlightAdded ? addedKeys : []),
      ]);
      queueQuantityHighlights(
        targetOwnerId,
        findNumericQuantityChangeKeys(existingState, filtered)
      );
      if (!filtered.length) {
        return {
          addedCount: 0,
          skippedLabels,
          skippedIngredients: skipped,
          alreadyListedLabels: [],
          restoredLabels: [],
        };
      }

      if (!isClientOnline) {
        const didUpdate = applyOwnerStateMutation(targetOwnerId, (state) =>
          addIngredientsToState(state, filtered, createId, options?.position, options?.restoreMeasurement)
        );
        if (didUpdate) {
          queueOfflineMutation({
            kind: "ADD_ITEMS",
            ownerId: targetOwnerId,
            ingredients: filtered,
            position: options?.position ?? "start",
            restoreMeasurement: options?.restoreMeasurement,
          });
        }
        return {
          addedCount: filtered.length,
          skippedLabels,
          skippedIngredients: skipped,
          alreadyListedLabels,
          restoredLabels,
        };
      }

      void applyOwnerStateMutation(targetOwnerId, (state) =>
        addIngredientsToState(state, filtered, createId, options?.position, options?.restoreMeasurement)
      );

      void runRemoteMutation({
        kind: "ADD_ITEMS",
        ownerId: targetOwnerId,
        ingredients: filtered,
        position: options?.position ?? "start",
        restoreMeasurement: options?.restoreMeasurement,
      });
      return {
        addedCount: filtered.length,
        skippedLabels,
        skippedIngredients: skipped,
        alreadyListedLabels,
        restoredLabels,
      };
    },
    [
      applyOwnerStateMutation,
      filterIngredientsAgainstPantry,
      isAuthenticated,
      isClientOnline,
      localStore,
      queueItemHighlights,
      queueQuantityHighlights,
      queueOfflineMutation,
      remoteLists,
      resolveOwnerId,
      runRemoteMutation,
      setLocalStore,
    ]
  );

  const removeItem = useCallback(
    (key: string, ownerOverride?: string, group?: string) => {
      if (!key) return;
      const remove = (state: ShoppingListState) => removeItemFromState(state, key, group);
      const ownerId = resolveOwnerId(ownerOverride);
      if (!isAuthenticated || ownerId === LOCAL_OWNER_ID) {
        setLocalStore(remove);
        return;
      }
      if (!ownerId) return;
      const operation: OfflineMutation = group === undefined
        ? { kind: "REMOVE_ITEM", ownerId, label: key }
        : { kind: "REMOVE_MEASUREMENT", ownerId, label: key, group };
      applyOwnerStateMutation(ownerId, remove);
      if (isClientOnline) void runRemoteMutation(operation);
      else queueOfflineMutation(operation);
    },
    [
      applyOwnerStateMutation,
      isAuthenticated,
      isClientOnline,
      queueOfflineMutation,
      resolveOwnerId,
      runRemoteMutation,
    ]
  );

  const clearList = useCallback(
    (ownerOverride?: string) => {
      if (!isAuthenticated) {
        setLocalStore((current) => clearListState(current));
        return;
      }

      const targetOwnerId = resolveOwnerId(ownerOverride);
      if (!targetOwnerId) return;

      if (targetOwnerId === LOCAL_OWNER_ID) {
        setLocalStore((current) => clearListState(current));
        return;
      }

      if (!isClientOnline) {
        const didUpdate = applyOwnerStateMutation(targetOwnerId, (state) =>
          clearListState(state)
        );
        if (didUpdate) {
          queueOfflineMutation({
            kind: "CLEAR_LIST",
            ownerId: targetOwnerId,
          });
        }
        return;
      }

      commitRemoteLists((current) => {
        let changed = false;
        const next = current.map((list) => {
          if (list.ownerId !== targetOwnerId) {
            return list;
          }
          const updatedState = clearListState(list.state);
          if (updatedState === list.state) {
            return list;
          }
          changed = true;
          return { ...list, state: updatedState };
        });
        return changed ? next : current;
      });
      void runRemoteMutation({
        kind: "CLEAR_LIST",
        ownerId: targetOwnerId,
      });
    },
    [
      applyOwnerStateMutation,
      commitRemoteLists,
      isAuthenticated,
      isClientOnline,
      queueOfflineMutation,
      resolveOwnerId,
      runRemoteMutation,
      setLocalStore,
    ]
  );

  const reorderItems = useCallback(
    (orderedKeys: string[], ownerOverride?: string) => {
      if (!orderedKeys.length) return;

      if (!isAuthenticated) {
        setLocalStore((current) => reorderState(current, orderedKeys));
        return;
      }

      const targetOwnerId = resolveOwnerId(ownerOverride);
      if (!targetOwnerId) return;

      if (!isClientOnline) {
        const didUpdate = applyOwnerStateMutation(targetOwnerId, (state) =>
          reorderState(state, orderedKeys)
        );
        if (didUpdate) {
          queueOfflineMutation({
            kind: "REORDER_ITEMS",
            ownerId: targetOwnerId,
            order: orderedKeys,
          });
        }
        return;
      }

      const targetList = remoteLists.find(
        (list) => list.ownerId === targetOwnerId
      );
      if (targetList) {
        const updatedState = reorderState(targetList.state, orderedKeys);
        if (updatedState === targetList.state) {
          return;
        }
      }

      commitRemoteLists((current) => {
        let changed = false;
        const next = current.map((list) => {
          if (list.ownerId !== targetOwnerId) {
            return list;
          }
          const updatedState = reorderState(list.state, orderedKeys);
          if (updatedState === list.state) {
            return list;
          }
          changed = true;
          return { ...list, state: updatedState };
        });
        return changed ? next : current;
      });

      void runRemoteMutation({
        kind: "REORDER_ITEMS",
        ownerId: targetOwnerId,
        order: orderedKeys,
      });
    },
    [
      applyOwnerStateMutation,
      commitRemoteLists,
      isAuthenticated,
      isClientOnline,
      queueOfflineMutation,
      remoteLists,
      resolveOwnerId,
      runRemoteMutation,
    ]
  );

  const setCrossedOff = useCallback(
    (key: string, crossed: boolean, ownerOverride?: string) => {
      if (!key) {
        return;
      }
      const timestamp = crossed ? Date.now() : null;

      if (!isAuthenticated) {
        setLocalStore((current) => setCrossedOffFlag(current, key, timestamp));
        return;
      }

      const targetOwnerId = resolveOwnerId(ownerOverride);
      if (!targetOwnerId) {
        return;
      }

      if (!isClientOnline) {
        const didUpdate = applyOwnerStateMutation(targetOwnerId, (state) =>
          setCrossedOffFlag(state, key, timestamp)
        );
        if (didUpdate) {
          queueOfflineMutation({
            kind: "SET_CROSSED_OFF",
            ownerId: targetOwnerId,
            label: key,
            crossedOffAt: timestamp,
          });
        }
        return;
      }

      commitRemoteLists((current) => {
        let changed = false;
        const next = current.map((list) => {
          if (list.ownerId !== targetOwnerId) {
            return list;
          }
          const nextState = setCrossedOffFlag(list.state, key, timestamp);
          if (nextState === list.state) {
            return list;
          }
          changed = true;
          return { ...list, state: nextState };
        });
        return changed ? next : current;
      });

      void runRemoteMutation({
        kind: "SET_CROSSED_OFF",
        ownerId: targetOwnerId,
        label: key,
        crossedOffAt: timestamp,
      });
    },
    [
      applyOwnerStateMutation,
      commitRemoteLists,
      isAuthenticated,
      isClientOnline,
      queueOfflineMutation,
      resolveOwnerId,
      runRemoteMutation,
      setLocalStore,
    ]
  );

  const getEntriesForItem = useCallback(
    (key: string, ownerOverride?: string) => {
      if (!key) {
        return null;
      }

      const readEntries = (state: ShoppingListState | null | undefined) => {
        const record = state?.[key];
        if (!record) {
          return null;
        }
        return record.entries.map((entry) => ({ ...entry }));
      };

      if (!isAuthenticated) {
        return readEntries(localStore);
      }

      const targetOwnerId = resolveOwnerId(ownerOverride);
      if (!targetOwnerId) {
        return null;
      }

      if (targetOwnerId === LOCAL_OWNER_ID) {
        return readEntries(localStore);
      }

      const targetList = remoteLists.find(
        (list) => list.ownerId === targetOwnerId
      );
      if (!targetList) {
        return null;
      }

      return readEntries(targetList.state);
    },
    [isAuthenticated, localStore, remoteLists, resolveOwnerId]
  );

  const updateCategory = useCallback(
    async (item: ShoppingListItem, category: ShoppingCategory | null) => {
      const { ownerId, storageKey: label } = item;
      if (ownerId === LOCAL_OWNER_ID) {
        setLocalCategories(current => setCategory(current, label, category));
        return;
      }
      const update = (choice: ShoppingCategory | null) => {
        commitRemoteLists(lists => lists.map(list => list.ownerId === ownerId
          ? { ...list, categoryPreferences: setCategory(list.categoryPreferences ?? {}, label, choice) }
          : list
        ));
      };
      update(category);
      const operation = { kind: "SET_CATEGORY" as const, ownerId, label, category };
      if (!isClientOnline) {
        queueOfflineMutation(operation);
        return;
      }
      const result = await runRemoteMutation(operation);
      if (!result.success) {
        const current = remoteListsRef.current.find(list => list.ownerId === ownerId);
        if (current?.categoryPreferences?.[label] === (category ?? undefined)) {
          update(item.category ?? null);
        }
        throw result.error;
      }
    },
    [isClientOnline, commitRemoteLists, queueOfflineMutation, runRemoteMutation]
  );

  const updateItemQuantity = useCallback(
    async (key: string, quantityText: string, group: string, ownerOverride?: string) => {
      if (!key) {
        throw new Error("Missing list item identifier");
      }

      if (!isAuthenticated) {
        setLocalStore((current) =>
          applyQuantityOverrideToState(current, key, quantityText, group)
        );
        return;
      }

      const targetOwnerId = resolveOwnerId(ownerOverride);
      if (!targetOwnerId) {
        throw new Error("Select a shopping list first");
      }

      if (!isClientOnline) {
        const didUpdate = applyOwnerStateMutation(targetOwnerId, (state) =>
          applyQuantityOverrideToState(state, key, quantityText, group)
        );
        if (didUpdate) {
          queueOfflineMutation({
            kind: "UPDATE_QUANTITY",
            ownerId: targetOwnerId,
            label: key,
            quantity: quantityText,
            group,
          });
        }
        return;
      }

      const currentItem = () =>
        remoteListsRef.current.find((list) => list.ownerId === targetOwnerId)?.state[key];
      const previous = currentItem();
      applyOwnerStateMutation(targetOwnerId, (state) =>
        applyQuantityOverrideToState(state, key, quantityText, group)
      );
      const optimistic = currentItem();
      const result = await runRemoteMutation({
        kind: "UPDATE_QUANTITY",
        ownerId: targetOwnerId,
        label: key,
        quantity: quantityText,
        group,
      });

      if (!result.success) {
        if (previous && optimistic) {
          applyOwnerStateMutation(targetOwnerId, (state) =>
            state[key] === optimistic ? { ...state, [key]: previous } : state
          );
        }
        throw result.error;
      }
    },
    [
      applyOwnerStateMutation,
      runRemoteMutation,
      isAuthenticated,
      isClientOnline,
      queueOfflineMutation,
      resolveOwnerId,
    ]
  );

  const resolvedLists = useMemo<OwnerListState[]>(() => {
    let base: OwnerListState[] = [];
    if (isAuthenticated) {
      if (isRemote) {
        base = remoteLists;
      } else if (currentUserId) {
        base = [
          {
            ownerId: currentUserId,
            ownerLabel: selfListLabel,
            ownerDisplayName: derivedSelfDisplayName,
            isSelf: true,
            state: {},
          },
        ];
      }
    } else {
      base = [
        {
          ownerId: LOCAL_OWNER_ID,
          ownerLabel: localListLabel,
          ownerDisplayName: derivedSelfDisplayName,
          isSelf: true,
          state: localStore,
          categoryPreferences: localCategories,
        },
      ];
    }

    if (!base.length) {
      return base;
    }

    const prioritizedOwnerId =
      selectedOwnerId ?? persistedOwnerIdRef.current ?? null;
    const ordered = base.slice();
    if (prioritizedOwnerId) {
      const index = ordered.findIndex(
        (list) => list.ownerId === prioritizedOwnerId
      );
      if (index > 0) {
        const [match] = ordered.splice(index, 1);
        ordered.unshift(match);
      }
    }
    return ordered;
  }, [
    currentUserId,
    isAuthenticated,
    isRemote,
    derivedSelfDisplayName,
    localListLabel,
    localCategories,
    localStore,
    remoteLists,
    selectedOwnerId,
    selfListLabel,
  ]);

  useEffect(() => {
    if (!resolvedLists.length) return;
    setSelectedOwnerId((current) => {
      if (current && resolvedLists.some((list) => list.ownerId === current)) {
        return current;
      }
      if (!hasLoadedStoredSelection) {
        return current;
      }
      if (isAuthenticated && !hasSyncedRemoteLists) {
        return current;
      }
      const fallbackOwnerId = resolvedLists[0]?.ownerId ?? current;
      if (fallbackOwnerId && fallbackOwnerId !== current) {
        persistedOwnerIdRef.current = fallbackOwnerId;
      }
      return fallbackOwnerId ?? current;
    });
  }, [
    hasLoadedStoredSelection,
    hasSyncedRemoteLists,
    isAuthenticated,
    resolvedLists,
  ]);

  useEffect(() => {
    const preferred = persistedOwnerIdRef.current;
    if (!preferred || selectedOwnerId === preferred) {
      return;
    }
    if (!resolvedLists.some((list) => list.ownerId === preferred)) {
      return;
    }
    setSelectedOwnerId(preferred);
  }, [resolvedLists, selectedOwnerId]);

  useEffect(() => {
    if (!hasLoadedStoredSelection || typeof window === "undefined") {
      return;
    }
    const storageKey = getSelectedOwnerStorageKey(
      isAuthenticated ? currentUserId : null
    );
    if (selectedOwnerId) {
      window.localStorage.setItem(storageKey, selectedOwnerId);
    } else {
      window.localStorage.removeItem(storageKey);
    }
  }, [
    currentUserId,
    hasLoadedStoredSelection,
    isAuthenticated,
    selectedOwnerId,
  ]);

  const activeList = useMemo(() => {
    if (!resolvedLists.length) return null;
    if (selectedOwnerId) {
      const matching = resolvedLists.find(
        (list) => list.ownerId === selectedOwnerId
      );
      if (matching) {
        return matching;
      }
    }
    return resolvedLists[0] ?? null;
  }, [resolvedLists, selectedOwnerId]);

  const activePantryOwnerId = useMemo(() => {
    if (!isAuthenticated) {
      return null;
    }
    return activeList?.ownerId ?? currentUserId ?? null;
  }, [activeList?.ownerId, currentUserId, isAuthenticated]);

  useEffect(() => {
    if (pantryOwnerIdRef.current === activePantryOwnerId) {
      return;
    }
    pantryOwnerIdRef.current = activePantryOwnerId;
    pantryHydratedRef.current = false;
    pantryLookupRef.current = new Set();
    setPantryItems([]);
    if (activePantryOwnerId && isAuthenticated) {
      void refreshPantry().catch(() => undefined);
    }
  }, [activePantryOwnerId, isAuthenticated, refreshPantry]);

  const items = useMemo(() => {
    if (!activeList) return [];
    return mapStateToItems(activeList.state, activeList);
  }, [activeList]);

  const listsMeta = useMemo<ShoppingListListMeta[]>(() => {
    return resolvedLists.map((list) => ({
      ownerId: list.ownerId,
      ownerLabel: list.ownerLabel,
      ownerDisplayName: list.ownerDisplayName,
      isSelf: list.isSelf,
      totalItems: Object.keys(list.state).length,
    }));
  }, [resolvedLists]);

  const totalItems = items.length;

  const selectList = useCallback(
    (ownerId: string) => {
      setSelectedOwnerId(ownerId);
      persistedOwnerIdRef.current = ownerId;
      if (typeof window !== "undefined") {
        const storageKey = getSelectedOwnerStorageKey(
          isAuthenticated ? currentUserId : null
        );
        window.localStorage.setItem(storageKey, ownerId);
      }
    },
    [currentUserId, isAuthenticated]
  );

  const renameList = useCallback(
    async (ownerId: string, nextLabel: string) => {
      const trimmed = nextLabel.trim();
      if (!trimmed) {
        throw new Error("List name cannot be empty.");
      }

      if (!isAuthenticated) {
        if (ownerId !== LOCAL_OWNER_ID) {
          throw new Error("You can only rename lists you own.");
        }
        setLocalListLabel(trimmed);
        return;
      }

      if (!currentUserId || ownerId !== currentUserId) {
        throw new Error("You can only rename lists you own.");
      }

      if (!isClientOnline) {
        throw new Error("Reconnect to rename your synced list.");
      }

      const response = await fetch("/api/shopping-list/label", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: trimmed }),
      });
      const payload = (await response.json().catch(() => null)) as {
        label?: string;
        error?: string;
      } | null;

      if (!response.ok) {
        throw new Error(payload?.error ?? "Unable to rename list.");
      }

      const resolvedLabel = payload?.label?.trim() || trimmed;
      setSelfListLabel(resolvedLabel);
      commitRemoteLists((current) =>
        current.map((list) =>
          list.ownerId === ownerId
            ? { ...list, ownerLabel: resolvedLabel }
            : list
        )
      );
      setExternalUpdateNotice((notice) =>
        notice && notice.ownerId === ownerId
          ? { ...notice, ownerLabel: resolvedLabel }
          : notice
      );
    },
    [
      commitRemoteLists,
      currentUserId,
      isAuthenticated,
      isClientOnline,
      setExternalUpdateNotice,
      setLocalListLabel,
      setSelfListLabel,
    ]
  );

  const activeListId = activeList?.ownerId ?? selectedOwnerId ?? null;

  const value = useMemo(
    () => ({
      items,
      lists: listsMeta,
      selectedListId: activeListId,
      selectList,
      renameList,
      addItems,
      removeItem,
      clearList,
      reorderItems,
      setCrossedOff,
      getEntriesForItem,
      updateCategory,
      updateQuantity: updateItemQuantity,
      highlightedQuantityKeys,
      clearQuantityHighlights,
      highlightedItemKeys,
      clearItemHighlights,
      totalItems,
      isSyncing,
      isRemote,
      externalUpdateNotice,
      acknowledgeExternalUpdate,
      refreshCollaborativeLists,
      hasLoadedStoredSelection,
      pantryItems,
      isPantrySyncing,
      addPantryItem,
      removePantryItem,
      refreshPantry,
    }),
    [
      items,
      listsMeta,
      activeListId,
      selectList,
      renameList,
      addItems,
      removeItem,
      clearList,
      reorderItems,
      setCrossedOff,
      getEntriesForItem,
      updateCategory,
      updateItemQuantity,
      highlightedQuantityKeys,
      clearQuantityHighlights,
      highlightedItemKeys,
      clearItemHighlights,
      totalItems,
      isSyncing,
      isRemote,
      externalUpdateNotice,
      acknowledgeExternalUpdate,
      refreshCollaborativeLists,
      hasLoadedStoredSelection,
      pantryItems,
      isPantrySyncing,
      addPantryItem,
      removePantryItem,
      refreshPantry,
    ]
  );

  return (
    <ShoppingListContext.Provider value={value}>
      {children}
    </ShoppingListContext.Provider>
  );
}

export function useShoppingList() {
  const context = useContext(ShoppingListContext);
  if (!context) {
    throw new Error(
      "useShoppingList must be used within a ShoppingListProvider"
    );
  }
  return context;
}

function findAddNoticeLabels(
  state: ShoppingListState,
  ingredients: IncomingIngredient[]
) {
  const alreadyListedLabels = new Set<string>();
  const restoredLabels = new Set<string>();
  const addedKeys = new Set<string>();
  ingredients.forEach(({ value }) => {
    const parsed = parseIngredient(value);
    const key = parsed.normalizedLabel || normalizeLabel(parsed.label);
    if (!key) {
      return;
    }

    const existing = state[key];
    if (!existing) {
      addedKeys.add(key);
      return;
    }
    if (existing.crossedOffAt != null) {
      addedKeys.add(key);
      restoredLabels.add(existing.label);
      return;
    }

    if (
      parsed.amountValue !== null ||
      parsed.quantityText.trim() ||
      normalizeMeasureText(parsed.measureText)
    ) {
      return;
    }
    const hasAsListedEntry = existing?.entries.some((entry) => {
      const quantity = entry.quantityText.trim().toLowerCase();
      return (
        entry.amountValue === null &&
        !normalizeMeasureText(entry.measureText) &&
        (!quantity || quantity === "as listed")
      );
    });
    if (existing && hasAsListedEntry) {
      alreadyListedLabels.add(existing.label);
    }
  });
  return {
    alreadyListedLabels: Array.from(alreadyListedLabels),
    restoredLabels: Array.from(restoredLabels),
    addedKeys: Array.from(addedKeys),
  };
}

function findNumericQuantityChangeKeys(
  state: ShoppingListState,
  ingredients: IncomingIngredient[]
) {
  const keys = new Set<string>();
  ingredients.forEach(({ value }) => {
    const parsed = parseIngredient(value);
    const key = parsed.normalizedLabel || normalizeLabel(parsed.label);
    if (
      key &&
      parsed.amountValue !== null &&
      state[key] &&
      state[key].crossedOffAt == null
    ) {
      keys.add(key);
    }
  });
  return Array.from(keys);
}

function clearListState(state: ShoppingListState): ShoppingListState {
  if (!Object.keys(state).length) {
    return state;
  }
  return {};
}

function mapStateToItems(
  state: ShoppingListState,
  meta: OwnerListState
): ShoppingListItem[] {
  return Object.entries(state)
    .map(([key, record]) => {
      const quantities = shoppingQuantityParts(record.entries);
      return {
        id: `${meta.ownerId}:${key}`,
        storageKey: key,
        category: meta.categoryPreferences?.[key],
        label: record.label,
        quantities,
        unitSummary: quantities.map(part => part.unitSummary).join(" + "),
        occurrences: record.entries.length,
        sources: collectSourceTitles(record.entries),
        order: record.order ?? 0,
        ownerId: meta.ownerId,
        ownerLabel: meta.ownerLabel,
        isSelf: meta.isSelf,
        crossedOffAt: record.crossedOffAt ?? null,
      };
    })
    .sort((a, b) => {
      if (a.order !== b.order) {
        return a.order - b.order;
      }
      return a.label.localeCompare(b.label);
    });
}

type PantryApiItem = {
  id: string;
  label: string;
  normalizedLabel: string;
  addedAt?: string;
  updatedAt?: string;
};

function mapPantryApiItem(payload: PantryApiItem): PantryItemRecord {
  return {
    id: payload.id,
    label: payload.label,
    normalizedLabel: payload.normalizedLabel,
    addedAt: payload.addedAt ? Date.parse(payload.addedAt) : Date.now(),
    updatedAt: payload.updatedAt ? Date.parse(payload.updatedAt) : Date.now(),
  };
}

function sortPantryRecords(records: PantryItemRecord[]) {
  return [...records].sort((a, b) => a.label.localeCompare(b.label));
}


function serializeListState(state: ShoppingListState) {
  const payload = Object.entries(state)
    .map(([key, record]) => ({
      key,
      order: record.order ?? 0,
      crossedOffAt: record.crossedOffAt ?? null,
      entries: record.entries.map((entry) => ({
        quantityText: entry.quantityText,
        quantityOverride: entry.quantityOverride,
        amountValue: entry.amountValue ?? null,
        measureText: entry.measureText ?? "",
        sourceRecipeId: entry.sourceRecipeId ?? null,
        sourceRecipeTitle: entry.sourceRecipeTitle ?? null,
      })),
    }))
    .sort((a, b) => a.key.localeCompare(b.key));
  return JSON.stringify(payload);
}

function reorderState(
  state: ShoppingListState,
  orderedKeys: string[]
): ShoppingListState {
  if (!orderedKeys.length) {
    return state;
  }
  const provided = orderedKeys.filter((key) => state[key]);
  const providedSet = new Set(provided);
  const missing = Object.keys(state).filter((key) => !providedSet.has(key));
  const nextOrderSequence = [...provided, ...missing];
  if (!nextOrderSequence.length) {
    return state;
  }
  let updated = false;
  const next: ShoppingListState = { ...state };
  nextOrderSequence.forEach((key, index) => {
    const record = state[key];
    if (!record) return;
    if ((record.order ?? 0) !== index) {
      next[key] = { ...record, order: index };
      updated = true;
    }
  });
  return updated ? next : state;
}

function reviveStore(value: unknown): ShoppingListState {
  if (!value || typeof value !== "object") {
    return {};
  }

  const result: ShoppingListState = {};
  let fallbackOrder = 0;

  Object.entries(value as Record<string, unknown>).forEach(([key, entry]) => {
    if (!entry || typeof entry !== "object") {
      return;
    }

    const record = entry as {
      label?: string;
      entries?: unknown[];
      quantity?: number;
      order?: unknown;
    };

    const resolveOrder = () => {
      if (typeof record.order === "number" && Number.isFinite(record.order)) {
        return record.order;
      }
      const assigned = fallbackOrder;
      fallbackOrder += 1;
      return assigned;
    };

    if (Array.isArray(record.entries)) {
      const hydratedEntries = record.entries
        .map((item) => reviveEntry(item))
        .filter((item): item is QuantityEntry => Boolean(item));
      if (!hydratedEntries.length) return;
      const labelSource =
        typeof record.label === "string" && record.label.length
          ? record.label
          : key;
      // Stored labels already have separate quantities. Re-parsing can strip
      // older free-text amounts while leaving their storage keys unchanged.
      result[key] = {
        label: labelSource,
        entries: hydratedEntries,
        order: resolveOrder(),
        crossedOffAt: normalizeCrossedOffStamp(
          (record as Record<string, unknown>).crossedOffAt
        ),
      };
      return;
    }

    const parsed = parseIngredient(
      typeof record.label === "string" ? record.label : key
    );
    const quantityCount =
      typeof record.quantity === "number" && Number.isFinite(record.quantity)
        ? Math.max(1, Math.round(record.quantity))
        : 1;
    const entriesArray: QuantityEntry[] = Array.from(
      { length: quantityCount },
      () => ({
        id: createId(),
        quantityText: parsed.quantityText || "As listed",
        amountValue: parsed.amountValue,
        measureText: parsed.measureText,
      })
    );
    result[key] = {
      label: parsed.label,
      entries: entriesArray,
      order: resolveOrder(),
      crossedOffAt: null,
    };
  });

  return result;
}

function normalizeCrossedOffStamp(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  return null;
}

function reviveEntry(value: unknown): QuantityEntry | null {
  if (!value || typeof value !== "object") return null;
  const entry = value as {
    id?: string;
    quantityText?: string;
    quantityOverride?: string;
    amountValue?: number;
    measureText?: string;
    sourceRecipeId?: string;
    sourceRecipeTitle?: string;
  };
  return {
    id: typeof entry.id === "string" ? entry.id : createId(),
    quantityText: entry.quantityText || "",
    quantityOverride: typeof entry.quantityOverride === "string" ? entry.quantityOverride : undefined,
    amountValue:
      typeof entry.amountValue === "number" ? entry.amountValue : null,
    measureText:
      normalizeMeasureText(entry.measureText || "") || entry.measureText || "",
    sourceRecipeId:
      typeof entry.sourceRecipeId === "string"
        ? entry.sourceRecipeId
        : undefined,
    sourceRecipeTitle:
      typeof entry.sourceRecipeTitle === "string"
        ? entry.sourceRecipeTitle
        : undefined,
  };
}

function readRemoteListCache(): OwnerListState[] {
  if (typeof window === "undefined") {
    return [];
  }
  const raw = window.localStorage.getItem(REMOTE_LIST_CACHE_KEY);
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .map((entry) => hydrateCachedOwnerList(entry))
      .filter((entry): entry is OwnerListState => Boolean(entry));
  } catch (error) {
    console.warn("Failed to parse cached shopping lists", error);
    return [];
  }
}

function hydrateCachedOwnerList(value: unknown): OwnerListState | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as {
    ownerId?: unknown;
    ownerLabel?: unknown;
    ownerDisplayName?: unknown;
    isSelf?: unknown;
    state?: unknown;
    categoryPreferences?: unknown;
  };
  const ownerId =
    typeof record.ownerId === "string" && record.ownerId.trim().length
      ? record.ownerId
      : null;
  if (!ownerId) {
    return null;
  }
  const ownerLabel =
    typeof record.ownerLabel === "string" && record.ownerLabel.trim().length
      ? record.ownerLabel
      : "Shared list";
  const ownerDisplayName =
    typeof record.ownerDisplayName === "string" &&
    record.ownerDisplayName.trim().length
      ? record.ownerDisplayName
      : ownerLabel;
  const revivedState = reviveStore(record.state);
  return {
    ownerId,
    ownerLabel,
    ownerDisplayName,
    isSelf: record.isSelf === true,
    state: revivedState,
    categoryPreferences: readCategoryPreferences(record.categoryPreferences),
  };
}

function persistRemoteListCache(lists: OwnerListState[]) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    if (!lists.length) {
      window.localStorage.removeItem(REMOTE_LIST_CACHE_KEY);
      return;
    }
    const payload = lists.map((list) => ({
      ownerId: list.ownerId,
      ownerLabel: list.ownerLabel,
      ownerDisplayName: list.ownerDisplayName,
      isSelf: list.isSelf,
      state: list.state,
      categoryPreferences: list.categoryPreferences,
    }));
    window.localStorage.setItem(REMOTE_LIST_CACHE_KEY, JSON.stringify(payload));
  } catch (error) {
    console.warn("Failed to cache shopping lists", error);
  }
}

function clearRemoteListCache() {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.removeItem(REMOTE_LIST_CACHE_KEY);
}

function readOfflineMutationCache(): OfflineMutation[] {
  if (typeof window === "undefined") {
    return [];
  }
  const raw = window.localStorage.getItem(OFFLINE_MUTATION_CACHE_KEY);
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .map((entry) => {
        const mutation = hydrateOfflineMutation(entry);
        if (!mutation) return null;
        mutation.mutationId = typeof entry.mutationId === "string" ? entry.mutationId : createId();
        return mutation;
      })
      .filter((entry): entry is OfflineMutation => Boolean(entry));
  } catch (error) {
    console.warn("Failed to parse offline shopping list queue", error);
    return [];
  }
}

function hydrateOfflineMutation(value: unknown): OfflineMutation | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  const kind =
    typeof record.kind === "string" && record.kind.length ? record.kind : null;
  if (!kind) {
    return null;
  }
  const ownerId =
    typeof record.ownerId === "string" && record.ownerId.trim().length
      ? record.ownerId
      : null;
  if (!ownerId) {
    return null;
  }
  switch (kind) {
    case "ADD_ITEMS": {
      if (!Array.isArray(record.ingredients)) {
        return null;
      }
      const ingredients = record.ingredients
        .map((entry) => hydrateOfflineIngredient(entry))
        .filter((entry): entry is IncomingIngredient => Boolean(entry));
      if (!ingredients.length) {
        return null;
      }
      return { kind: "ADD_ITEMS", ownerId, ingredients, position: record.position === "end" ? "end" : "start", restoreMeasurement: record.restoreMeasurement === true };
    }
    case "REMOVE_MEASUREMENT": {
      const { label, group } = record;
      if (typeof label !== "string" || !label || typeof group !== "string" || !group) return null;
      return { kind, ownerId, label, group };
    }
    case "REMOVE_ITEM": {
      const label =
        typeof record.label === "string" && record.label.length
          ? record.label
          : null;
      if (!label) {
        return null;
      }
      return { kind: "REMOVE_ITEM", ownerId, label };
    }
    case "CLEAR_LIST":
      return { kind: "CLEAR_LIST", ownerId };
    case "REORDER_ITEMS": {
      if (!Array.isArray(record.order)) {
        return null;
      }
      const order = record.order
        .map((entry) => (typeof entry === "string" ? entry : null))
        .filter((entry): entry is string => Boolean(entry));
      if (!order.length) {
        return null;
      }
      return { kind: "REORDER_ITEMS", ownerId, order };
    }
    case "SET_CATEGORY": {
      const { label, category } = record;
      if (typeof label !== "string" || !label.trim()) return null;
      if (category !== null && !isCategory(category)) return null;
      return { kind, ownerId, label, category };
    }
    case "UPDATE_QUANTITY": {
      const label =
        typeof record.label === "string" && record.label.length
          ? record.label
          : null;
      const quantity =
        typeof record.quantity === "string" ? record.quantity : null;
      if (!label || quantity === null) {
        return null;
      }
      const group = record.group;
      if (group !== undefined && (typeof group !== "string" || !group)) return null;
      return { kind: "UPDATE_QUANTITY", ownerId, label, quantity, group };
    }
    case "SET_CROSSED_OFF": {
      const label =
        typeof record.label === "string" && record.label.length
          ? record.label
          : null;
      if (!label) {
        return null;
      }
      if (record.crossedOffAt === null) {
        return { kind: "SET_CROSSED_OFF", ownerId, label, crossedOffAt: null };
      }
      if (
        typeof record.crossedOffAt === "number" &&
        Number.isFinite(record.crossedOffAt)
      ) {
        return {
          kind: "SET_CROSSED_OFF",
          ownerId,
          label,
          crossedOffAt: record.crossedOffAt,
        };
      }
      return null;
    }
    default:
      return null;
  }
}

function hydrateOfflineIngredient(value: unknown): IncomingIngredient | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as {
    value?: unknown;
    quantityOverride?: unknown;
    recipeId?: unknown;
    recipeTitle?: unknown;
  };
  const normalizedValue =
    typeof record.value === "string" && record.value.trim().length
      ? record.value
      : null;
  if (!normalizedValue) {
    return null;
  }
  const ingredient: IncomingIngredient = {
    value: normalizedValue,
  };
  if (typeof record.quantityOverride === "string") {
    ingredient.quantityOverride = record.quantityOverride;
  }
  if (typeof record.recipeId === "string" && record.recipeId.length) {
    ingredient.recipeId = record.recipeId;
  }
  if (typeof record.recipeTitle === "string" && record.recipeTitle.length) {
    ingredient.recipeTitle = record.recipeTitle;
  }
  return ingredient;
}

function persistOfflineMutationCache(mutations: OfflineMutation[]) {
  if (typeof window === "undefined") {
    return;
  }
  try {
    if (!mutations.length) {
      window.localStorage.removeItem(OFFLINE_MUTATION_CACHE_KEY);
      return;
    }
    window.localStorage.setItem(
      OFFLINE_MUTATION_CACHE_KEY,
      JSON.stringify(mutations)
    );
  } catch (error) {
    console.warn("Failed to cache offline shopping list changes", error);
  }
}

function clearOfflineMutationCache() {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.removeItem(OFFLINE_MUTATION_CACHE_KEY);
}
