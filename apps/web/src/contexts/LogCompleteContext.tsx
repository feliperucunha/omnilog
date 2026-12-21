import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence } from "framer-motion";
import type { LogCompleteState } from "@/components/ItemReviewForm";
import { LogCompleteDialog } from "@/components/LogCompleteDialog";
import * as storage from "@/lib/storage";

export const SHOW_COMPLETE_MODAL_STORAGE_KEY = "geeklogs-showCompleteModal";

export function getShowCompleteModal(): boolean {
  const stored = storage.getItemSync(SHOW_COMPLETE_MODAL_STORAGE_KEY);
  return stored !== "false";
}

interface LogCompleteContextValue {
  showLogComplete: (state: LogCompleteState, onDismiss?: () => void) => void;
  closeLogComplete: () => void;
}

const LogCompleteContext = createContext<LogCompleteContextValue | null>(null);

export function useLogComplete(): LogCompleteContextValue {
  const ctx = useContext(LogCompleteContext);
  if (!ctx) throw new Error("useLogComplete must be used within LogCompleteProvider");
  return ctx;
}

export function LogCompleteProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<LogCompleteState | null>(null);
  const onDismissRef = useRef<(() => void) | undefined>(undefined);

  /** Preload so getItemSync returns correct value (Android/Capacitor). */
  useEffect(() => {
    void storage.getItem(SHOW_COMPLETE_MODAL_STORAGE_KEY);
  }, []);

  const showLogComplete = useCallback((s: LogCompleteState, onDismiss?: () => void) => {
    if (!getShowCompleteModal()) return;
    onDismissRef.current = onDismiss;
    setState(s);
  }, []);

  const closeLogComplete = useCallback(() => {
    const onDismiss = onDismissRef.current;
    onDismissRef.current = undefined;
    setState(null);
    onDismiss?.();
  }, []);

  return (
    <LogCompleteContext.Provider value={{ showLogComplete, closeLogComplete }}>
      {children}
      <AnimatePresence mode="wait">
        {state != null && (
          <LogCompleteDialog key="log-complete" state={state} onClose={closeLogComplete} />
        )}
      </AnimatePresence>
    </LogCompleteContext.Provider>
  );
}
