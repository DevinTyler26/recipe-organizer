"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import {
  convertQuantitySummary,
  getConvertibleMeasureOptions,
  getMeasureDisplay,
  MEASURE_OPTIONS,
  splitShoppingQuantity,
  type ShoppingListItem,
} from "@/lib/shopping-list";

type Props = {
  item: ShoppingListItem;
  highlighted: boolean;
  onSave: (quantity: string) => Promise<void>;
};

const action = "min-h-11 rounded-xl px-2 text-left text-sm font-medium hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50";
const field = "min-h-11 min-w-0 rounded-xl border border-slate-300 bg-white px-2 text-base focus:border-rose-400 focus:ring-2 focus:ring-rose-100";

export function QuantityPill({ item, highlighted, onSave }: Props) {
  const { label, unitSummary, originalSummary } = item;
  const current = splitShoppingQuantity(unitSummary);
  const [open, setOpen] = useState<"menu" | "edit" | null>(null);
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || saving) return;
    if (open === "edit") input.current?.select();
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) {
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
    setSaving(true);
    setError("");
    try {
      // An empty override clears the adjustment on all contributing entries.
      await onSave(value === originalSummary ? "" : value);
      close();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to update quantity");
    } finally {
      setSaving(false);
    }
  }

  const options = open === "menu" && current.value !== null
    ? getConvertibleMeasureOptions(unitSummary).filter(({ value }) => value !== current.unit)
    : [];

  const reset = originalSummary && (
    <button type="button" className={action + " w-full text-rose-700"} disabled={saving}
      onClick={() => save("")}>
      Reset to recipe amount
      <span className="block text-xs font-normal text-slate-500">{originalSummary}</span>
    </button>
  );

  return (
    <div ref={root} data-expanded={open || undefined}
      className="text-slate-700 [overflow-wrap:anywhere]"
      onKeyDown={(event) => {
        if (open && !saving && event.key === "Escape") {
          event.stopPropagation();
          close();
        }
      }}>
      {open !== "edit" && (
        <div data-quantity-highlight-key={`${item.ownerId}::${item.storageKey}`}
          className={`inline-flex max-w-full divide-x divide-slate-200 overflow-hidden rounded-full border border-slate-300 bg-white text-sm font-medium tabular-nums ${highlighted ? "shopping-quantity-highlight" : ""}`}>
          <button type="button" onClick={edit} disabled={saving}
            aria-label={`Edit quantity and unit for ${label}, ${unitSummary}`}
            className="min-h-9 min-w-0 px-3 hover:bg-rose-50 focus-visible:-outline-offset-2 pointer-coarse:min-h-11 pointer-coarse:min-w-11">
            {current.amount}
          </button>
          <button type="button" ref={trigger} disabled={saving}
            aria-label={`Unit options for ${label}, ${unitSummary}`}
            aria-expanded={open === "menu"}
            className="flex min-h-9 min-w-11 items-center justify-center gap-1 px-3 hover:bg-rose-50 focus-visible:-outline-offset-2 aria-expanded:bg-rose-50 aria-expanded:text-rose-700 pointer-coarse:min-h-11"
            onClick={() => open ? close() : setOpen("menu")}>
            {current.unitLabel}
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none"
              className={open ? "rotate-180" : ""}>
              <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      )}
      {open && (
        <div className={`${item.crossedOffAt ? "-mr-10" : "-mr-18"} max-w-sm rounded-2xl border border-slate-200 bg-white p-2 shadow-sm sm:mr-0 ${open === "edit" ? "mt-5 -ml-13" : "mt-2 -ml-13 sm:ml-0"}`}>
          {open === "edit" ? (
            <form className="flex flex-wrap items-center gap-1.5" onSubmit={(event) => {
              event.preventDefault();
              const text = amount.trim();
              const parsed = splitShoppingQuantity(text);
              if (!text || (unit && (parsed.value === null || parsed.unit))) {
                setError("Enter an amount, or choose No unit for custom text.");
                return;
              }
              if (text === current.amount && unit === current.unit) {
                close();
                return;
              }
              const measure = getMeasureDisplay(unit, parsed.value ?? 1);
              void save([text, measure].filter(Boolean).join(" "));
            }}>
              <input ref={input} aria-label={`Amount for ${label}`} required
                placeholder="Amount" value={amount} disabled={saving}
                onChange={(event) => setAmount(event.target.value)}
                className={field + " w-20 flex-auto select-text"} />
              <select aria-label={`Unit for ${label}`} value={unit} disabled={saving}
                className={field + " w-28 flex-auto"}
                onChange={(event) => setUnit(event.target.value)}>
                <option value="">No unit</option>
                {MEASURE_OPTIONS.map(({ value, label }) => (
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
              {options.length > 0 && (
                <div className="grid grid-cols-2 border-b border-slate-100 pb-1">
                  <p className="px-2 py-1 text-xs font-semibold text-slate-500">Convert</p>
                  <p className="border-l border-slate-100 px-2 py-1 text-xs font-semibold text-slate-500">
                    Change unit only
                  </p>
                  {options.map(({ value }) => {
                    const converted = convertQuantitySummary(unitSummary, value);
                    if (!converted) return null;
                    const changed = current.amount + " " + getMeasureDisplay(value, current.value ?? 1);
                    return (
                      <Fragment key={value}>
                        <button type="button" className={action} disabled={saving}
                          aria-label={`Convert to ${converted}`} onClick={() => save(converted)}>
                          {converted}
                        </button>
                        <div className="flex border-l border-slate-100">
                          <button type="button" className={action + " w-full"} disabled={saving}
                            aria-label={`Change unit only to ${changed}`} onClick={() => save(changed)}>
                            {changed}
                          </button>
                        </div>
                      </Fragment>
                    );
                  })}
                </div>
              )}
              <button type="button" className={action + " w-full"} onClick={edit} disabled={saving}>
                Edit quantity &amp; unit
              </button>
              {reset}
            </>
          )}
          {saving && <p role="status" className="p-2 text-xs">Saving…</p>}
          {error && <p role="alert" className="p-2 text-xs text-rose-700">{error}</p>}
        </div>
      )}
    </div>
  );
}
