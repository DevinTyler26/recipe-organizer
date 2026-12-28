import { closestCenter, DndContext, type DragEndEvent, type SensorDescriptor, type SensorOptions } from "@dnd-kit/core";
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useMemo, useState } from "react";
import { categories, inferCategory, isCategory, restoreCategoryOrder, type ShoppingCategory, type CategoryItemOrder } from "@/lib/shopping-list-categories";
import type { ShoppingListItem } from "@/lib/shopping-list";

const viewKey = "recipe-organizer-shopping-view";

const orderKey = "recipe-organizer-category-order";

const styles: Record<ShoppingCategory, { icon: string; colors: string }> = {
  Produce: { icon: "🥬", colors: "bg-emerald-100 text-emerald-900" },
  "Meat & Seafood": { icon: "🥩", colors: "bg-rose-100 text-rose-900" },
  "Dairy & Eggs": { icon: "🥛", colors: "bg-indigo-100 text-indigo-900" },
  Bakery: { icon: "🥖", colors: "bg-amber-100 text-amber-900" },
  Pantry: { icon: "🥫", colors: "bg-orange-100 text-orange-900" },
  Frozen: { icon: "❄️", colors: "bg-sky-100 text-sky-900" },
  Other: { icon: "🛒", colors: "bg-slate-100 text-slate-800" },
};

function CategoryLabel({ category }: { category: ShoppingCategory }) {
  const { icon, colors } = styles[category];
  return (
    <span className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold ${colors}`}>
      <span aria-hidden="true" className="text-lg">{icon}</span>
      {category}
    </span>
  );
}

export function CategoryHeading({ category }: { category: ShoppingCategory }) {
  return <h3><CategoryLabel category={category} /></h3>;
}

export function useCategoryItemOrder(ownerId: string | null) {
  const key = `recipe-organizer-category-items:${ownerId}`;
  const [edits, setEdits] = useState<Record<string, CategoryItemOrder>>({});
  const saved = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? "{}") ?? {};
    } catch {
      return {};
    }
  }, [key]);
  const itemOrder: CategoryItemOrder = edits[key] ?? saved;

  function reorderCategoryItems(category: ShoppingCategory, keys: string[], active: string, over: string) {
    const from = keys.indexOf(active);
    const to = keys.indexOf(over);
    if (from < 0 || to < 0 || from === to) return;
    const next = { ...itemOrder, [category]: arrayMove(keys, from, to) };
    setEdits(current => ({ ...current, [key]: next }));
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Keep the order for this session.
    }
  }

  return { itemOrder, reorderCategoryItems };
}

export function useShoppingView() {
  const [editing, setEditing] = useState(false);
  const [order, setOrder] = useState(() => {
    try {
      return restoreCategoryOrder(JSON.parse(localStorage.getItem(orderKey) ?? "null"));
    } catch {
      return [...categories];
    }
  });

  function moveCategory(index: number, target: number) {
    if (index < 0 || target < 0 || target >= order.length || target === index) return;
    const next = arrayMove(order, index, target);
    setOrder(next);
    try {
      localStorage.setItem(orderKey, JSON.stringify(next));
    } catch {
      // Keep the order for this session.
    }
  }

  const [categorized, setCategorized] = useState(() => {
    if (typeof window === "undefined") return true;
    try {
      return localStorage.getItem(viewKey) !== "custom";
    } catch {
      return true;
    }
  });

  function selectView(enabled: boolean) {
    setEditing(false);
    setCategorized(enabled);
    try {
      localStorage.setItem(viewKey, enabled ? "categories" : "custom");
    } catch {
      // Keep the selection for this session.
    }
  }

  return { categorized, selectView, order, editing, setEditing, moveCategory };
}

function SortBy({ categorized, selectView }: ReturnType<typeof useShoppingView>) {
  return (
    <label className="flex min-w-0 items-center gap-1 text-xs font-medium text-slate-600 sm:gap-2 sm:text-sm">
      <span className="shrink-0">Sort by</span>
      <select
        value={categorized ? "categories" : "custom"}
        onChange={event => selectView(event.target.value === "categories")}
        className="min-w-0 cursor-pointer rounded-xl border border-slate-200 bg-white px-1 py-2 text-sm font-semibold text-slate-800 sm:px-2"
      >
        <option value="categories">By category</option>
        <option value="custom">Custom order</option>
      </select>
    </label>
  );
}

function SortableCategory({ category, index, moveCategory }: {
  category: ShoppingCategory;
  index: number;
  moveCategory: ReturnType<typeof useShoppingView>["moveCategory"];
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: category });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`relative flex items-center rounded-xl pr-1 ${styles[category].colors} ${isDragging ? "z-10 shadow-lg" : ""}`}
    >
      <button
        ref={setActivatorNodeRef}
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Drag ${category}`}
        className="flex min-w-0 flex-1 touch-none select-none items-center text-left cursor-grab active:cursor-grabbing"
      >
        <span aria-hidden="true" className="pl-3 text-xl opacity-60">⠿</span>
        <CategoryLabel category={category} />
      </button>
      {([-1, 1] as const).map(direction => (
        <button
          key={direction}
          type="button"
          aria-label={`Move ${category} ${direction === -1 ? "up" : "down"}`}
          disabled={index + direction < 0 || index + direction >= categories.length}
          onClick={() => moveCategory(index, index + direction)}
          className="h-11 w-11 shrink-0 rounded-lg text-xl hover:bg-white/60 disabled:opacity-25"
        >
          {direction === -1 ? "↑" : "↓"}
        </button>
      ))}
    </li>
  );
}

export function ShoppingSortControls({ sensors, ...view }: ReturnType<typeof useShoppingView> & {
  sensors: SensorDescriptor<SensorOptions>[];
}) {
  const { editing, setEditing, order, moveCategory, categorized } = view;

  function handleDragEnd({ active, over }: DragEndEvent) {
    if (!over) return;
    moveCategory(order.findIndex(name => name === active.id), order.findIndex(name => name === over.id));
  }

  return (
    <div className="mb-2 flex min-h-0 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {editing ? <h3 className="text-sm font-semibold text-slate-800">Drag to reorder</h3> : <SortBy {...view} />}
        {categorized && (
          <button
            type="button"
            aria-expanded={editing}
            onClick={() => setEditing(!editing)}
            className="ml-auto rounded-xl bg-sky-50 px-2 py-2 text-xs font-semibold sm:px-3 sm:text-sm text-sky-800 hover:bg-sky-100"
          >
            {editing ? "Done" : (
              <span>Reorder<span className="max-[359px]:sr-only"> categories</span></span>
            )}
          </button>
        )}
      </div>
      {editing && (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={order} strategy={verticalListSortingStrategy}>
            <ol className="mt-3 min-h-0 space-y-2 overflow-y-auto overscroll-contain">
              {order.map((category, index) => (
                <SortableCategory key={category} category={category} index={index} moveCategory={moveCategory} />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      )}
    </div>
  );
}

export function CategoryPicker({ item, onChange }: {
  item: ShoppingListItem;
  onChange: (category: ShoppingCategory | null) => void;
}) {
  const category = item.category ?? inferCategory(item.label);
  return (
    <label className="relative flex h-10 w-7 max-[359px]:w-6 shrink-0 items-center justify-center gap-0.5 rounded-lg text-slate-500 hover:bg-slate-100 focus-within:ring-2 focus-within:ring-sky-400">
      <span aria-hidden="true">{styles[category].icon}</span>
      <span aria-hidden="true" className="text-xs max-[359px]:hidden">⌄</span>
      <select
        title={category}
        aria-label={`Category for ${item.label}`}
        value={item.category ?? ""}
        onChange={event => {
          const value = event.target.value;
          onChange(isCategory(value) ? value : null);
        }}
        onTouchStart={event => event.stopPropagation()}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      >
        <option value="">Auto · {inferCategory(item.label)}</option>
        {categories.map(category => <option key={category}>{category}</option>)}
      </select>
    </label>
  );
}
