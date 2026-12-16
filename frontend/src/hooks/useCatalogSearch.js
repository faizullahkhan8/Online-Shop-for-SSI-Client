import { useEffect, useState } from "react";

export function useDebouncedSearch(draft, applied, onSearch, enabled = true) {
    useEffect(() => {
        const term = draft.trim();
        if (!enabled || term === applied) return;
        const timer = setTimeout(() => onSearch(term), 350);
        return () => clearTimeout(timer);
    }, [applied, draft, enabled, onSearch]);
}

export function useSlowSearch(pending) {
    const [visible, setVisible] = useState(false);
    useEffect(() => {
        if (!pending) return;
        const timer = setTimeout(() => setVisible(true), 500);
        return () => {
            clearTimeout(timer);
            setVisible(false);
        };
    }, [pending]);

    return pending && visible;
}
