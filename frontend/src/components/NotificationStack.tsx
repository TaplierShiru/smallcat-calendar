import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import {
  clearNotifications,
  dismissNotification,
  subscribeNotifications,
  type AppNotification,
} from "../lib/notifications";

const EXIT_MS = 140;
const AUTO_DISMISS_MS = 5000;

export function NotificationStack() {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [leaving, setLeaving] = useState<Set<number>>(new Set());
  const leavingRef = useRef(new Set<number>());
  const autoTimers = useRef(new Map<number, number>());
  const itemRefs = useRef(new Map<number, HTMLDivElement>());
  const pendingRects = useRef<Map<number, DOMRect> | null>(null);

  useEffect(() => subscribeNotifications(setItems), []);

  useLayoutEffect(() => {
    // FLIP: after a removal, move surviving toasts from their old positions to the new layout.
    const rects = pendingRects.current;
    if (!rects) {
      return;
    }
    pendingRects.current = null;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    for (const [id, oldRect] of rects) {
      const element = itemRefs.current.get(id);
      if (!element) {
        continue;
      }

      const delta = oldRect.top - element.getBoundingClientRect().top;
      if (delta === 0) {
        continue;
      }

      element.animate(
        [
          { transform: `translateY(${delta}px)` },
          { transform: "translateY(0)" },
        ],
        { duration: EXIT_MS, easing: "ease-out" },
      );
    }
  }, [items]);

  const requestDismiss = useCallback((id: number) => {
    if (leavingRef.current.has(id)) {
      return;
    }

    const timer = autoTimers.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      autoTimers.current.delete(id);
    }

    leavingRef.current.add(id);
    setLeaving(new Set(leavingRef.current));

    window.setTimeout(() => {
      const rects = new Map<number, DOMRect>();
      for (const [itemId, element] of itemRefs.current) {
        if (itemId !== id) {
          rects.set(itemId, element.getBoundingClientRect());
        }
      }
      pendingRects.current = rects;

      dismissNotification(id);
      leavingRef.current.delete(id);
      setLeaving(new Set(leavingRef.current));
    }, EXIT_MS);
  }, []);

  useEffect(() => {
    for (const item of items) {
      if (
        !autoTimers.current.has(item.id) &&
        !leavingRef.current.has(item.id)
      ) {
        const timer = window.setTimeout(
          () => requestDismiss(item.id),
          AUTO_DISMISS_MS,
        );
        autoTimers.current.set(item.id, timer);
      }
    }

    for (const [id, timer] of autoTimers.current) {
      if (!items.some((item) => item.id === id)) {
        window.clearTimeout(timer);
        autoTimers.current.delete(id);
      }
    }
  }, [items, requestDismiss]);

  useEffect(
    () => () => {
      for (const timer of autoTimers.current.values()) {
        window.clearTimeout(timer);
      }
      autoTimers.current.clear();
    },
    [],
  );

  const clearAll = () => {
    for (const timer of autoTimers.current.values()) {
      window.clearTimeout(timer);
    }
    autoTimers.current.clear();
    pendingRects.current = null;

    const ids = items.map((item) => item.id);
    leavingRef.current = new Set(ids);
    setLeaving(new Set(ids));

    window.setTimeout(() => {
      clearNotifications();
      leavingRef.current = new Set();
      setLeaving(new Set());
    }, EXIT_MS);
  };

  if (items.length === 0) {
    return null;
  }

  return (
    <div className="notification-stack" aria-live="polite">
      {items.map((item) => (
        <div
          key={item.id}
          ref={(node) => {
            if (node) {
              itemRefs.current.set(item.id, node);
            } else {
              itemRefs.current.delete(item.id);
            }
          }}
          className={`notification-item${leaving.has(item.id) ? " is-leaving" : ""}`}
        >
          <div
            className={`notification notification--${item.kind}${
              leaving.has(item.id) ? " is-leaving" : ""
            }`}
            role={item.kind === "error" ? "alert" : "status"}
          >
            <span className="notification-message">{item.message}</span>
            <button
              type="button"
              className="notification-close"
              aria-label="Dismiss notification"
              onClick={() => requestDismiss(item.id)}
            >
              ×
            </button>
          </div>
        </div>
      ))}
      {items.length > 1 && (
        <button
          type="button"
          className="notification-clear"
          onClick={clearAll}
        >
          Clear all
        </button>
      )}
    </div>
  );
}
