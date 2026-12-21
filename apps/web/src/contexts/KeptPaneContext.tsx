import { createContext, useContext, useEffect, useRef } from "react";

/** False while a kept-alive page (Search / Dashboard / Statistics) is mounted but hidden. */
const KeptPaneActiveContext = createContext(true);

export const KeptPaneActiveProvider = KeptPaneActiveContext.Provider;

/**
 * Ref for event listeners: hidden panes skip background refetches; AnimatedOutlet remounts them
 * on return when something they would have reloaded changed.
 */
export function useKeptPaneActiveRef(): { readonly current: boolean } {
  const active = useContext(KeptPaneActiveContext);
  const ref = useRef(active);
  useEffect(() => {
    ref.current = active;
  }, [active]);
  return ref;
}
