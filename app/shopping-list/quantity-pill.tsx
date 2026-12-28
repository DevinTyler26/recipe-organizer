"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  convertQuantitySummary,
  displayShoppingQuantity,
  getConvertibleMeasureOptions,
  getMeasureDisplay,
  getUnitChangeOptions,
  getEditableMeasureOptions,
  parseIngredient,
  splitShoppingQuantity,
  type ShoppingListItem,
} from "@/lib/shopping-list";

type Props = {
  item: ShoppingListItem;
  part: ShoppingListItem["quantities"][number];
  highlighted: boolean;
  onRemove: () => void;
  onSave: (quantity: string) => Promise<void>;
};

const shortUnits: Record<string, string> = {
  pound: "lb", pounds: "lb", ounce: "oz", ounces: "oz",
  tablespoon: "tbsp", tablespoons: "tbsp", teaspoon: "tsp", teaspoons: "tsp",
  kilogram: "kg", kilograms: "kg", gram: "g", grams: "g",
};

const action = "min-h-11 rounded-xl px-2 text-left text-sm font-medium hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50";
const field = "min-h-11 min-w-0 rounded-xl border border-slate-300 bg-white px-2 text-base focus:border-rose-400 focus:ring-2 focus:ring-rose-100";

type QuantityRowProps = {
  item: ShoppingListItem;
  highlighted: boolean;
  onRemove: (part: Props["part"]) => void;
  onSave: (quantity: string, group: string) => Promise<void>;
};

export function QuantityRow({ item, highlighted, onRemove, onSave }: QuantityRowProps) {
  const multiple = item.quantities.length > 1;
  return (
    <div
      className={`col-start-[-2] flex min-w-0 gap-1 overflow-x-auto [scrollbar-width:none] ${
        multiple ? "max-w-[min(40vw,19rem)]" : "max-w-32"
      }`}
      onTouchStart={event => event.stopPropagation()}
    >
      {item.quantities.map(part => (
        <QuantityPill
          key={part.group}
          item={item}
          part={part}
          highlighted={highlighted}
          onRemove={() => onRemove(part)}
          onSave={value => onSave(value, part.group)}
        />
      ))}
    </div>
  );
}

function QuantityPill({ item, part, highlighted, onSave, onRemove }: Props) {
  const { label } = item;
  const { unitSummary, originalSummary } = part;
  const current = splitShoppingQuantity(unitSummary);
  const display = displayShoppingQuantity(unitSummary);
  const [open, setOpen] = useState<"menu" | "edit" | "remove" | "zero" | null>(null);
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const cancelRemoval = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const menu = panel.current;
    const anchor = trigger.current;
    if (!open || !menu || !anchor) return;

    function position() {
      if (!menu || !anchor) return;
      const rect = anchor.getBoundingClientRect();
      const viewport = window.visualViewport;
      const top = viewport?.offsetTop ?? 0;
      const bottom = top + (viewport?.height ?? window.innerHeight);
      const gap = 8;
      const below = bottom - rect.bottom - 2 * gap;
      const above = rect.top - top - 2 * gap;
      const flip = below < menu.scrollHeight + 2 && above > below;
      const height = Math.max(0, flip ? above : below);
      menu.style.maxHeight = `${height}px`;
      menu.style.top = `${flip ? rect.top - gap - menu.offsetHeight : rect.bottom + gap}px`;
      menu.style.left = `${Math.max(gap, rect.right - menu.offsetWidth)}px`;
    }

    position();
    const observer = new ResizeObserver(position);
    observer.observe(menu);
    window.addEventListener("scroll", position, true);
    window.addEventListener("resize", position);
    window.visualViewport?.addEventListener("resize", position);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", position, true);
      window.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("resize", position);
    };
  }, [open]);

  useEffect(() => {
    if (!open || saving) return;
    if (open === "edit") input.current?.select();
    if (open === "remove" || open === "zero") cancelRemoval.current?.focus({ preventScroll: true });
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node) && !panel.current?.contains(event.target as Node)) {
        setOpen(null);
        setError("");
      }
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open, saving]);

  function close() {
    setOpen(null);
    setError("");
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }

  function edit() {
    setAmount(unitSummary === "As listed" ? "" : current.amount);
    setUnit(current.unit);
    setError("");
    setOpen("edit");
  }

  async function save(value: string) {
    if (saving) return;
    if (splitShoppingQuantity(value).value === 0) {
      setError("");
      setOpen("zero");
      return;
    }
    setSaving(true);
    setError("");
    try {
      // An empty override clears the adjustment for this measurement.
      await onSave(value === originalSummary ? "" : value);
      close();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to update quantity");
    } finally {
      setSaving(false);
    }
  }

  const unitChanges = open === "menu" ? getUnitChangeOptions(unitSummary) : [];
  const conversions = open === "menu" && current.value !== null
    ? getConvertibleMeasureOptions(unitSummary).filter(({ value }) => value !== current.unit)
    : [];

  const reset = originalSummary && (
    <button type="button" className={action + " w-full text-rose-700"} disabled={saving}
      onClick={() => save("")}>
      Reset to recipe amount
      <span className="block text-xs font-normal text-slate-500">{displayShoppingQuantity(originalSummary).summary}</span>
    </button>
  );

  return (
    <div ref={root} data-expanded={open || undefined}
      className="contents text-slate-700 [overflow-wrap:anywhere]"
      onKeyDown={(event) => {
        if (open && !saving && event.key === "Escape") {
          event.stopPropagation();
          close();
        }
      }}>
      <div data-quantity-highlight-key={`${item.ownerId}::${item.storageKey}`}
        className={`flex w-fit max-w-32 shrink-0 overflow-hidden max-[359px]:text-xs rounded-xl border border-slate-200 bg-white text-sm font-medium tabular-nums whitespace-nowrap ${highlighted ? "shopping-quantity-highlight" : ""}`}>
        <button type="button" onClick={edit} disabled={saving}
          title={display.amount !== current.amount ? unitSummary : undefined}
          aria-label={`Edit quantity and unit for ${label}, ${display.summary}`}
          className="min-h-9 min-w-0 truncate pl-2 pr-0.5 max-[359px]:pl-1 hover:bg-rose-50 focus-visible:-outline-offset-2 pointer-coarse:min-h-10">
          {display.amount}
        </button>
        <button type="button" ref={trigger} disabled={saving}
          aria-label={`Unit options for ${label}, ${display.summary}`}
          aria-expanded={Boolean(open)}
          className="flex min-h-9 min-w-0 items-center justify-center gap-0.5 pl-0.5 pr-1.5 max-[359px]:pr-1 hover:bg-rose-50 focus-visible:-outline-offset-2 aria-expanded:bg-rose-50 aria-expanded:text-rose-700 pointer-coarse:min-h-10"
          onClick={() => open ? close() : setOpen("menu")}>
          <span className="min-w-0 truncate">
            {item.quantities.length > 1 ? shortUnits[display.unitLabel] ?? display.unitLabel : display.unitLabel}
          </span>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none"
            className={open ? "shrink-0 max-[359px]:w-3 rotate-180" : "shrink-0 max-[359px]:w-3"}>
            <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      {open && createPortal(
        <div
          ref={panel}
          className={`fixed z-50 max-w-[calc(100vw-1rem)] overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-2 text-slate-700 shadow-xl [overflow-wrap:anywhere] ${
            open === "menu" && !unitChanges.length ? "w-56" : "w-80"
          }`}
          onTouchStart={event => event.stopPropagation()}
          onTouchMove={event => event.stopPropagation()}
        >
          {open === "remove" || open === "zero" ? (
            <div role="group" aria-label="Confirm removal" className="p-1">
              <p className="text-sm font-semibold text-slate-900" aria-live="polite">
                {open === "zero" && "You entered zero. "}
                {item.quantities.length === 1
                  ? `Remove ${label} from the shopping list?`
                  : `Remove ${display.summary} from ${label}?`}
              </p>
              <p className="mt-1 text-xs text-slate-600">
                {item.quantities.length === 1
                  ? "This is the last measurement. Your recipes will stay unchanged."
                  : "The other measurements will stay on your list."}
              </p>
              <div className="mt-2 flex flex-wrap justify-end gap-2">
                <button ref={cancelRemoval} type="button" onClick={close} className={action}>Cancel</button>
                <button type="button" onClick={onRemove}
                  className="min-h-11 rounded-xl bg-rose-700 px-3 text-sm font-semibold text-white hover:bg-rose-800">
                  {item.quantities.length === 1 ? "Remove item" : "Remove measurement"}
                </button>
              </div>
            </div>
          ) : open === "edit" ? (
            <form className="flex flex-wrap items-center gap-1.5" onSubmit={(event) => {
              event.preventDefault();
              const text = amount.trim();
              const parsed = parseIngredient(text);
              if (!text || (unit && (parsed.quantityText !== text || parsed.measureText))) {
                setError("Enter just the amount or range, such as 2 or 2–3.");
                return;
              }
              if (current.unit && !getEditableMeasureOptions(current.unit).some(option => option.value === unit)) {
                setError("Choose a compatible unit.");
                return;
              }
              if (parsed.amountValue !== 0 && text === current.amount && unit === current.unit) {
                close();
                return;
              }
              const measure = getMeasureDisplay(unit, parsed.amountValue ?? 2);
              void save([text, measure].filter(Boolean).join(" "));
            }}>
              <input ref={input} aria-label={`Amount for ${label}`} required
                placeholder="Amount" value={amount} disabled={saving}
                onChange={(event) => setAmount(event.target.value)}
                className={field + " w-20 flex-auto select-text"} />
              <select aria-label={`Unit for ${label}`} value={unit} disabled={saving}
                className={field + " w-28 flex-auto"}
                onChange={(event) => setUnit(event.target.value)}>
                {!current.unit && <option value="">No unit</option>}
                {getEditableMeasureOptions(current.unit).map(({ value, label }) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
              <div className="ml-auto flex gap-1">
                <button type="submit" disabled={saving} aria-label="Save quantity"
                  className="size-11 rounded-xl bg-slate-900 text-lg text-white hover:bg-rose-600">✓</button>
                <button type="button" disabled={saving} aria-label="Cancel quantity edit"
                  className="size-11 rounded-xl text-lg hover:bg-slate-100" onClick={close}>✕</button>
              </div>
              {reset}
            </form>
          ) : (
            <>
              {unitChanges.length > 0 && (
                <div className={`grid border-b border-slate-100 pb-1 ${conversions.length ? "grid-cols-2 divide-x divide-slate-100" : ""}`}>
                  {conversions.length > 0 && (
                    <div className="min-w-0">
                      <p className="px-2 py-1 text-xs font-semibold text-slate-500">Convert</p>
                      <div className="flex max-h-60 flex-col overflow-y-auto overscroll-contain">
                        {conversions.map(({ value }) => {
                          const converted = convertQuantitySummary(unitSummary, value);
                          if (!converted) return null;
                          const shown = displayShoppingQuantity(converted).summary;
                          return (
                            <button key={value} type="button" className={action + " shrink-0"} disabled={saving}
                              aria-label={`Convert to ${shown}`} onClick={() => save(converted)}>
                              {shown}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="px-2 py-1 text-xs font-semibold text-slate-500">Change unit only</p>
                    <div className="flex max-h-60 flex-col overflow-y-auto overscroll-contain">
                      {unitChanges.map(({ value, summary }) => {
                        const shown = displayShoppingQuantity(summary).summary;
                        return (
                          <button key={value} type="button" className={action + " shrink-0"} disabled={saving}
                            aria-label={`Change unit only to ${shown}`} onClick={() => save(summary)}>
                            {shown}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
              <button type="button" className={action + " w-full"} onClick={edit} disabled={saving}>
                Edit quantity &amp; unit
              </button>
              {reset}
              <button type="button" className={action + " w-full text-rose-700"} disabled={saving}
                onClick={() => { setError(""); setOpen("remove"); }}>
                Remove measurement
              </button>
            </>
          )}
          {saving && <p role="status" className="p-2 text-xs">Saving…</p>}
          {error && <p role="alert" className="p-2 text-xs text-rose-700">{error}</p>}
        </div>,
        document.body
      )}
    </div>
  );
}
