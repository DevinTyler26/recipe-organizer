"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  type ReactNode,
} from "react";

export type ToastTone = "success" | "info" | "error";

type ToastMessage = {
  id: number;
  message: string;
  tone: ToastTone;
  onClick?: () => void;
  actionLabel?: string;
};

type ToastContextValue = {
  showToast: (
    message: string,
    tone?: ToastTone,
    options?: ToastOptions
  ) => void;
};

type ToastOptions = {
  onClick?: () => void;
  actionLabel?: string;
};

const toneStyles: Record<ToastTone, string> = {
  success:
    "border-emerald-100 bg-emerald-50 text-emerald-700 shadow-emerald-100/80",
  info: "border-slate-200 bg-white text-slate-700 shadow-slate-200/80",
  error: "border-rose-200 bg-rose-50 text-rose-700 shadow-rose-100/80",
};

const ToastContext = createContext<ToastContextValue | null>(null);

type ToastState = {
  active: ToastMessage | null;
  queue: ToastMessage[];
};

type ToastAction =
  | { type: "ENQUEUE"; toast: ToastMessage }
  | { type: "ADVANCE" };

const toastReducer = (state: ToastState, action: ToastAction): ToastState => {
  switch (action.type) {
    case "ENQUEUE": {
      if (!state.active) {
        return { active: action.toast, queue: state.queue };
      }
      return { active: state.active, queue: [...state.queue, action.toast] };
    }
    case "ADVANCE": {
      if (state.queue.length === 0) {
        return { active: null, queue: [] };
      }
      const [next, ...rest] = state.queue;
      return { active: next, queue: rest };
    }
    default:
      return state;
  }
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [{ active }, dispatch] = useReducer(toastReducer, {
    active: null,
    queue: [],
  });

  const showToast = useCallback(
    (message: string, tone: ToastTone = "success", options?: ToastOptions) => {
      const id = Date.now() + Math.random();
      dispatch({
        type: "ENQUEUE",
        toast: {
          id,
          message,
          tone,
          onClick: options?.onClick,
          actionLabel: options?.actionLabel,
        },
      });
    },
    []
  );

  useEffect(() => {
    if (!active) {
      return;
    }
    const timeoutId = window.setTimeout(
      () => dispatch({ type: "ADVANCE" }),
      3600
    );
    return () => window.clearTimeout(timeoutId);
  }, [active]);

  const dismissActiveToast = useCallback(() => {
    dispatch({ type: "ADVANCE" });
  }, []);

  const value = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[1200] flex justify-center px-4 sm:bottom-auto sm:top-6 sm:justify-end">
        {active && (
          <div
            className={`pointer-events-auto flex min-w-0 max-w-sm flex-wrap items-center justify-end gap-3 rounded-2xl border px-4 py-3 text-sm font-semibold shadow-xl transition ${
              toneStyles[active.tone]
            } ${active.onClick ? "cursor-pointer" : ""}`}
            onClick={() => {
              if (active.onClick) {
                active.onClick();
                dismissActiveToast();
              }
            }}
          >
            <span className="flex-1 basis-full leading-snug wrap-anywhere sm:basis-0">
              {active.message}
            </span>
            {active.onClick && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  active.onClick?.();
                  dismissActiveToast();
                }}
                className="rounded-full border border-slate-300 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.3em] text-slate-600 transition hover:border-slate-400 hover:text-slate-900"
              >
                {active.actionLabel?.toUpperCase() ?? "OPEN"}
              </button>
            )}
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                dismissActiveToast();
              }}
              className="rounded-full border border-slate-300 p-1 text-xs font-semibold text-slate-500 transition hover:border-slate-400 hover:text-slate-700"
            >
              X
            </button>
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return context;
}
