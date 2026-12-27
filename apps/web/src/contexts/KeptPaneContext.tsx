import { createContext, useContext, useEffect, useRef } from "react";

type KeptPaneState = {
  /** False while a kept-alive page (Search / Dashboard / Statistics) is mounted but hidden. */
  active: boolean;
  /** Bumped when the pane becomes visible again after its in-flight requests were cancelled. */
  resumeToken: number;
};

const KeptPaneContext = createContext<KeptPaneState>({ active: true, resumeToken: 0 });

export const KeptPaneProvider = KeptPaneContext.Provider;

/**
 * Runs `handler` on a window event. While the kept pane is hidden the call is deferred and runs once
 * when the pane is shown again, so hidden pages don't refetch (and keep their state and scroll).
 */
export function useWindowEventWhileVisible(eventName: string, handler: () => void, enabled = true): void {
  const { active } = useContext(KeptPaneContext);
  const activeRef = useRef(active);
  const handlerRef = useRef(handler);
  const pendingRef = useRef(false);
  useEffect(() => {
    handlerRef.current = handler;
  });

  useEffect(() => {
    if (!enabled) return;
    const onEvent = () => {
      if (activeRef.current) handlerRef.current();
      else pendingRef.current = true;
    };
    window.addEventListener(eventName, onEvent);
    return () => window.removeEventListener(eventName, onEvent);
  }, [eventName, enabled]);

  useEffect(() => {
    activeRef.current = active;
    if (!active || !pendingRef.current) return;
    pendingRef.current = false;
    if (enabled) handlerRef.current();
  }, [active, enabled]);
}

/** Add to the dependencies of loads that must re-run when a kept pane resumes. */
export function useKeptPaneResumeToken(): number {
  return useContext(KeptPaneContext).resumeToken;
}
