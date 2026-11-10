import { useCallback, useRef, useState } from "react";

export function usePendingActions() {
    const locks = useRef(new Set());
    const [pending, setPending] = useState({});

    const run = useCallback(async (key, action, task) => {
        if (locks.current.has(key)) return;
        locks.current.add(key);
        const setAction = value => setPending(previous => ({ ...previous, [key]: value }));
        setAction(action);
        try {
            return await task(setAction);
        } finally {
            locks.current.delete(key);
            setPending(previous => {
                const next = { ...previous };
                delete next[key];
                return next;
            });
        }
    }, []);

    const isLocked = useCallback(key => locks.current.has(key), []);
    return { pending, run, isLocked };
}
