import React, { createContext, useCallback, useContext, useState } from "react";

export type ToastTone = "info" | "success" | "error";

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  notify: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<ToastItem[]>([]);

  const notify = useCallback((message: string, tone: ToastTone = "info") => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setItems((prev) => [...prev.slice(-2), { id, message, tone }]);
    window.setTimeout(() => {
      setItems((prev) => prev.filter((item) => item.id !== id));
    }, 2600);
  }, []);

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div className="pointer-events-none fixed left-4 right-4 top-[max(env(safe-area-inset-top),14px)] z-[120] flex flex-col items-center gap-2">
        {items.map((item) => (
          <div
            key={item.id}
            onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}
            className={`hs-fade-in pointer-events-auto max-h-32 max-w-sm overflow-hidden break-words rounded-2xl px-4 py-2.5 text-center text-xs font-medium shadow-lg backdrop-blur-md ${
              item.tone === "error"
                ? "bg-[#d64545] text-white"
                : item.tone === "success"
                  ? "bg-[#1f9d55] text-white"
                  : "border border-[var(--border-strong)] bg-[var(--bg-surface-solid)] text-[var(--text-primary)]"
            }`}
          >
            <p className="line-clamp-4">{item.message}</p>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
};

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
