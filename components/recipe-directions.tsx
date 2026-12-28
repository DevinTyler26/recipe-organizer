import { useEffect, useId, useRef, useState } from "react";

export function RecipeDirections({ text }: { text: string }) {
  const id = useId();
  const directions = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [hasMore, setHasMore] = useState(false);

  useEffect(() => {
    const paragraph = directions.current;
    if (!paragraph) return;

    const observer = new ResizeObserver(() => {
      const lineHeight = parseFloat(getComputedStyle(paragraph).lineHeight);
      setHasMore(paragraph.offsetHeight > 4 * lineHeight);
    });
    observer.observe(paragraph);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="mt-1 flex items-start border-t border-rose-100 pt-2 text-sm">
      <div id={id} className={expanded ? "min-w-0 flex-1" : "min-w-0 flex-1 max-h-[4lh] overflow-hidden"}>
        <p ref={directions} className="whitespace-pre-wrap text-slate-500">{text}</p>
      </div>
      {hasMore && (
        <button
          type="button"
          aria-label={expanded ? "Show less" : "Show more"}
          aria-controls={id}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="flex h-8 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-rose-400"
        >
          <span
            aria-hidden="true"
            className={`size-2.5 border-b-2 border-r-2 ${expanded ? "rotate-225" : "-translate-y-0.5 rotate-45"}`}
          />
        </button>
      )}
    </div>
  );
}
