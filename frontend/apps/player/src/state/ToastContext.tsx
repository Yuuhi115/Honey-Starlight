import React, { createContext, useCallback, useContext, useState } from "react";

export type ToastKind = "success" | "error" | "info";

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

interface ToastContextValue {
  notify: (message: string, kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const notify = useCallback((message: string, kind: ToastKind = "info") => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, kind, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 2600);
  }, []);

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div className="pointer-events-none fixed bottom-24 right-5 z-50 flex flex-col gap-2">
        {toasts.map((t) => {
          const accent =
            t.kind === "success"
              ? "border-[var(--status-success)] text-[var(--status-success)]"
              : t.kind === "error"
                ? "border-[var(--status-danger)] text-[var(--status-danger)]"
                : "border-[var(--accent-honey)] text-[var(--accent-honey)]";
          return (
            <div
              key={t.id}
              className={`hs-glass pointer-events-auto rounded-xl border px-4 py-2.5 text-xs font-medium shadow-lg ${accent}`}
            >
              <span className="text-[var(--text-primary)]">{t.message}</span>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
