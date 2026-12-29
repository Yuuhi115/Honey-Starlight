type BackHandler = () => boolean;

const handlers: BackHandler[] = [];

declare global {
  interface Window {
    __hsHandleBack?: () => boolean;
  }
}

function dispatchBack(): boolean {
  for (let i = handlers.length - 1; i >= 0; i -= 1) {
    try {
      if (handlers[i]()) {
        return true;
      }
    } catch {
      // continue to lower handler
    }
  }
  return false;
}

if (typeof window !== "undefined") {
  window.__hsHandleBack = dispatchBack;
}

/**
 * Registers a LIFO Android back-gesture handler.
 * Return `true` to consume the back gesture (stay in app), or `false` to pass through.
 */
export function registerBackHandler(handler: BackHandler): () => void {
  handlers.push(handler);
  return () => {
    const idx = handlers.lastIndexOf(handler);
    if (idx >= 0) {
      handlers.splice(idx, 1);
    }
  };
}
