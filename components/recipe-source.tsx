import { useRef, useState } from "react";
import { parseSourceUrl, sourceNames, sourceUrlError, type RecipeSource } from "@/lib/recipe-source";

const inputStyle = "mt-1 w-full min-w-0 rounded-xl border border-slate-200 bg-white/70 px-3 py-2 text-base text-slate-900 outline-none transition focus:border-amber-400 focus:ring-4 focus:ring-amber-100";
const actionStyle = "py-2 text-sm font-medium text-rose-700 underline underline-offset-4";

export function RecipeSourceFields({ value, onChange }: {
  value: RecipeSource[];
  onChange: (value: RecipeSource[]) => void;
}) {
  const [renaming, setRenaming] = useState<number | null>(null);
  const names = sourceNames(value);
  const lastInput = useRef<HTMLInputElement>(null);

  function update(index: number, changes: Partial<RecipeSource>) {
    onChange(value.map((entry, i) => i === index ? { ...entry, ...changes } : entry));
  }

  return (
    <fieldset className="min-w-0 text-sm font-medium text-slate-700">
      <legend>Source links (optional)</legend>
      {value.map((entry, index) => {
        const source = names[index];
        const invalid = parseSourceUrl(entry.url) === undefined;
        const errorId = `recipe-source-error-${index}`;
        return (
          <div key={index} className="space-y-2 [&+div]:mt-1">
            <div className="flex items-center gap-2">
              <input
                ref={index === value.length - 1 ? lastInput : undefined}
                type="text"
                inputMode="url"
                aria-label={`Source link ${index + 1}`}
                autoCapitalize="none"
                spellCheck={false}
                value={entry.url}
                onChange={(event) => update(index, { url: event.target.value })}
                onBlur={() => {
                  if (source && !/^https?:\/\//i.test(entry.url.trim())) {
                    update(index, { url: source.href });
                  }
                }}
                aria-invalid={invalid}
                aria-describedby={invalid ? errorId : undefined}
                placeholder="example.com/recipe"
                className={inputStyle}
              />
              {(value.length > 1 || entry.url || entry.label) && (
                <button
                  type="button"
                  aria-label={`Remove source link ${index + 1}`}
                  className={actionStyle}
                  onClick={() => {
                    setRenaming(null);
                    onChange(value.length === 1
                      ? [{ url: "", label: "" }]
                      : value.filter((_, i) => i !== index));
                  }}
                >
                  Remove
                </button>
              )}
            </div>
            {invalid && <p id={errorId} className="text-rose-700">{sourceUrlError}</p>}
            {source && (
              <div className="flex items-center gap-2 text-xs text-slate-600">
                {renaming === index ? (
                  <>
                    <input
                      autoFocus
                      aria-label={`Name on recipe card for source link ${index + 1}`}
                      placeholder={source.defaultName}
                      value={entry.label}
                      className={inputStyle}
                      onChange={(event) => update(index, { label: event.target.value })}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          setRenaming(null);
                        }
                      }}
                    />
                    <button type="button" className="py-2 underline" onClick={() => setRenaming(null)}>
                      Done
                    </button>
                  </>
                ) : (
                  <>
                    <span className="wrap-anywhere">{source.name} ↗</span>
                    <button
                      type="button"
                      className="py-2 underline"
                      aria-label={`Rename source link ${index + 1}`}
                      onClick={() => setRenaming(index)}
                    >
                      Rename
                    </button>
                  </>
                )}
                {entry.label && (
                  <button
                    type="button"
                    className="shrink-0 py-2 underline"
                    onClick={() => {
                      update(index, { label: "" });
                      setRenaming(null);
                    }}
                  >
                    Reset name
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
      <button
        type="button"
        className="inline-flex min-h-8 items-center text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline focus-visible:ring-2 focus-visible:ring-amber-400"
        onClick={() => {
          setRenaming(null);
          onChange([...value, { url: "", label: "" }]);
          requestAnimationFrame(() => lastInput.current?.focus());
        }}
      >
        + Add link
      </button>
    </fieldset>
  );
}

export function RecipeSourceLinks({ sources, title }: { sources: RecipeSource[]; title: string }) {
  if (!sources.length) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-x-4">
      {sourceNames(sources).map((source, index) => {
        if (!source) return null;
        const { href, name } = source;
        return (
          <a
            key={index}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${name}, source ${index + 1} for ${title} (opens in a new tab)`}
            className={`${actionStyle} wrap-anywhere focus-visible:ring-2 focus-visible:ring-amber-400`}
          >
            {name} ↗
          </a>
        );
      })}
    </div>
  );
}
