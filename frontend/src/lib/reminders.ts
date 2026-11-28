import { useEffect, useRef } from "react";

import type { CalendarEvent } from "../types";
import {
  addDays,
  formatTime,
  fromDateKey,
  toDateKey,
  zonedCivilToInstant,
  zonedDateKey,
} from "./date";
import { expandRecurringEvents } from "./events";

/** Default lead time until per-calendar/per-event settings exist. */
const REMINDER_MINUTES = 30;
const CHECK_INTERVAL_MS = 60_000;
const DUE_WINDOW_MS = 90_000;
const ALL_DAY_START = "09:00";

/**
 * Fire browser notifications for events starting within the next two days.
 * Only runs while the app is open; there is no server-side delivery yet.
 */
export function useEventReminders(
  events: CalendarEvent[],
  timeZone: string,
): void {
  const notifiedRef = useRef(new Set<string>());

  useEffect(() => {
    if (!("Notification" in window) || Notification.permission !== "default") {
      return;
    }

    // Browsers require a user gesture for the permission prompt.
    const request = () => {
      void Notification.requestPermission();
    };
    document.addEventListener("pointerdown", request, { once: true });
    return () => document.removeEventListener("pointerdown", request);
  }, []);

  useEffect(() => {
    if (!("Notification" in window)) {
      return;
    }

    const check = () => {
      if (Notification.permission !== "granted") {
        return;
      }

      const now = new Date();
      const todayKey = zonedDateKey(now, timeZone);
      const occurrences = expandRecurringEvents(
        events,
        todayKey,
        toDateKey(addDays(fromDateKey(todayKey), 2)),
      );

      for (const event of occurrences) {
        const reminderAt = reminderTimeFor(event, timeZone);
        if (!reminderAt) {
          continue;
        }

        const elapsed = now.getTime() - reminderAt.getTime();
        if (elapsed < 0 || elapsed > DUE_WINDOW_MS) {
          continue;
        }

        const key = `${event.id}::${event.date}`;
        if (notifiedRef.current.has(key)) {
          continue;
        }
        notifiedRef.current.add(key);

        try {
          const notification = new Notification(`Reminder: ${event.title}`, {
            body: event.all_day
              ? "All day"
              : event.start
                ? `Starts at ${formatTime(event.start)}`
                : "Starting soon",
            tag: key,
          });

          notification.onclick = () => {
            window.focus();
            notification.close();
          };
        } catch {
          // Some mobile browsers require a service worker for notifications.
        }
      }
    };

    check();
    const timer = window.setInterval(check, CHECK_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [events, timeZone]);
}

/** Instant when a reminder should fire; all-day events default to 09:00 profile time. */
export function reminderTimeFor(
  event: CalendarEvent,
  timeZone: string,
): Date | null {
  const start = event.all_day ? ALL_DAY_START : event.start;
  if (!start) {
    return null;
  }

  const startAt = zonedCivilToInstant(event.date, start, timeZone);
  return new Date(startAt.getTime() - REMINDER_MINUTES * 60_000);
}
