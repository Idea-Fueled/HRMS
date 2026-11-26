import { useState, useCallback } from "react";

/**
 * Custom hook to keep active sub-tabs persistent across browser reloads / refreshes.
 * Reads initial value from sessionStorage if available, otherwise uses defaultTab.
 * Any updates are saved to sessionStorage immediately.
 */
export const usePersistentTab = (storageKey, defaultTab) => {
    const [tab, setTabState] = useState(() => {
        try {
            const saved = sessionStorage.getItem(storageKey);
            if (saved !== null && saved !== undefined && saved !== "") {
                return saved;
            }
        } catch {}
        return defaultTab;
    });

    const setTab = useCallback((newTab) => {
        setTabState(newTab);
        try {
            if (newTab !== null && newTab !== undefined) {
                sessionStorage.setItem(storageKey, String(newTab));
            }
        } catch {}
    }, [storageKey]);

    return [tab, setTab];
};

export default usePersistentTab;
