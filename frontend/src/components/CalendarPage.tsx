import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";

import { CalendarHeader } from "./CalendarHeader";
import { CalendarManager } from "./CalendarManager";
import { EventCreatePopover } from "./EventCreatePopover";
import { EventModal } from "./EventModal";
import { EventPreviewModal } from "./EventPreviewModal";
import { MiniCalendar } from "./MiniCalendar";
import { MonthView } from "./MonthView";
import { EyeIcon, TrashIcon } from "./NoteIcons";
import { NoteModal } from "./NoteModal";
import { SettingsModal } from "./SettingsModal";
import { TimeGridView } from "./TimeGridView";
import { api, updateCalendarPreferences } from "./../lib/api";
import { EVENT_COLORS } from "./../lib/colors";
import {
  addDays,
  addMonths,
  daysBetween,
  fromDateKey,
  getMonthGrid,
  getWeekDays,
  minutesFromTime,
  minutesToTime,
  startOfDay,
  startOfWeek,
  toDateKey,
  zonedDateKey,
} from "./../lib/date";
import {
  DRAFT_EVENT_ID,
  draftToPayload,
  eventFromUtc,
  expandRecurringEvents,
  formatEventTimeRange,
  RECURRENCE_LABELS,
  shiftEventByDays,
  toEventDraft,
} from "./../lib/events";
import { useEventReminders } from "./../lib/reminders";
import { notify } from "./../lib/notifications";
import type {
  Attachment,
  Calendar,
  CalendarEvent,
  CalendarNote,
  CalendarNoteDraft,
  CalendarView,
  DeleteScope,
  EditorState,
  EventCreateDraft,
  EventCreatePreview,
  EventDraft,
  EventSchedule,
  EventColor,
  User,
} from "./../types";

const LAST_START_MINUTES = 23 * 60 + 30;
const LAST_END_MINUTES = 23 * 60 + 59;
// Keep 48 in sync with TimeGridView's HOUR_HEIGHT.
const NOTE_GRID_HEIGHT = 24 * 48;
const SEARCH_STEP_MS = 1000;

type MoveScope = "all" | "future" | "single";
type SearchType = "event" | "note";
type SearchResult =
  | { kind: "event"; event: CalendarEvent }
  | { kind: "note"; note: CalendarNote };

interface PendingMove {
  occurrence: CalendarEvent;
  schedule: EventSchedule;
}

interface ViewedEvent {
  event: CalendarEvent;
  anchor: HTMLElement;
}

interface CalendarPageProps {
  user: User;
  onLogout: () => void;
  onUserUpdated: (user: User) => void;
}

export default function CalendarPage({
  user,
  onLogout,
  onUserUpdated,
}: CalendarPageProps) {
  const [view, setView] = useState<CalendarView>(() => user.calendar_view ?? storedView());
  const [cursor, setCursor] = useState<Date>(() =>
    fromDateKey(zonedDateKey(new Date(), user.time_zone)),
  );
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [notes, setNotes] = useState<CalendarNote[]>([]);
  const [noteEditor, setNoteEditor] = useState<{
    note?: CalendarNote;
  } | null>(null);
  const [calendars, setCalendars] = useState<Calendar[]>([]);
  const [calendarId, setCalendarId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [visibleIds, setVisibleIds] = useState<string[]>([]);
  const [calendarListQuery, setCalendarListQuery] = useState("");
  const [noteListQuery, setNoteListQuery] = useState("");
  const [lastEventCalendarId, setLastEventCalendarId] = useState<string | null>(null);
  const [editingCalendarId, setEditingCalendarId] = useState<string | null>(null);
  const [isCreatingCalendar, setIsCreatingCalendar] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [createDraft, setCreateDraft] = useState<EventCreateDraft | null>(null);
  const [createPreview, setCreatePreview] = useState<EventCreatePreview | null>(null);
  const [viewedEvent, setViewedEvent] = useState<ViewedEvent | null>(null);
  // Selection saved on the account; read once on load, then kept in visibleIds.
  const savedCalendarIds = useRef(user.visible_calendar_ids);
  const notesLoadRequestRef = useRef(0);
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const [pendingMove, setPendingMove] = useState<PendingMove | null>(null);
  const [moveScope, setMoveScope] = useState<MoveScope>("all");
  const [isApplyingMove, setIsApplyingMove] = useState(false);
  const [draggingEvent, setDraggingEvent] = useState<CalendarEvent | null>(null);
  const [showDragHint, setShowDragHint] = useState(false);
  const [isDragHintLeaving, setIsDragHintLeaving] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [searchCalendar, setSearchCalendar] = useState("all");
  const [searchCalendarOpen, setSearchCalendarOpen] = useState(false);
  const [searchCalendarText, setSearchCalendarText] = useState("");
  const [searchStart, setSearchStart] = useState("");
  const [searchEnd, setSearchEnd] = useState("");
  const [searchTypes, setSearchTypes] = useState<SearchType[]>([]);
  const [isSearchActive, setIsSearchActive] = useState(false);
  const [searchOptionsOpen, setSearchOptionsOpen] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchResult[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchEventsRef = useRef<CalendarEvent[]>([]);
  const searchActiveRef = useRef(false);
  const searchInFlightRef = useRef(false);
  const searchRequestRef = useRef(0);
  const searchFormRef = useRef<HTMLFormElement>(null);
  const searchOptionsRef = useRef<HTMLDetailsElement>(null);
  const searchDebounceRef = useRef<number | null>(null);
  const searchCriteriaRef = useRef({
    searchText,
    searchCalendar,
    searchStart,
    searchEnd,
    searchTypes,
    visibleIds,
  });
  searchCriteriaRef.current = {
    searchText,
    searchCalendar,
    searchStart,
    searchEnd,
    searchTypes,
    visibleIds,
  };

  const displayName = user.display_name?.trim() || user.email.split("@")[0];
  const initial = displayName.charAt(0).toUpperCase();

  const toDisplayEvent = useCallback(
    (event: CalendarEvent) => eventFromUtc(event, user.time_zone),
    [user.time_zone],
  );

  const toPayload = useCallback(
    (draft: EventDraft, calendarId: string) =>
      draftToPayload(draft, calendarId, user.time_zone),
    [user.time_zone],
  );

  const days = useMemo(() => {
    if (view === "day") {
      return [cursor];
    }

    if (view === "week") {
      return getWeekDays(cursor);
    }

    return getMonthGrid(cursor);
  }, [cursor, view]);

  const viewRangeStart = toDateKey(days[0]);
  const viewRangeEnd = toDateKey(days[days.length - 1]);
  const noteWeekStart = toDateKey(startOfWeek(cursor));
  const loadNotes = useCallback(
    async (silent = false) => {
      const requestId = ++notesLoadRequestRef.current;
      try {
        const next = await api.listNotes(undefined, {
          start: viewRangeStart,
          end: viewRangeEnd,
        });
        if (requestId === notesLoadRequestRef.current) {
          setNotes(next);
        }
      } catch (error) {
        if (!silent && requestId === notesLoadRequestRef.current) {
          notify.error(
            error instanceof Error ? error.message : "Could not load notes.",
          );
        }
      }
    },
    [viewRangeStart, viewRangeEnd],
  );

  // One fetch of all accessible events, filtered to the visible calendars.
  // Silent mode (background refresh) skips the loading/error UI and keeps the
  // current state when nothing changed, so a poll cannot flicker or animate.
  const loadVisibleEvents = useCallback(
    async (ids: string[], silent = false) => {
      if (!silent) {
        setIsLoading(true);
        setLoadError(null);
      }

      try {
        const all = await api.listEvents();
        const idSet = new Set(ids);
        const next = all
          .filter((event) => idSet.has(event.calendar_id))
          .map(toDisplayEvent);
        setEvents((current) =>
          JSON.stringify(current) === JSON.stringify(next) ? current : next,
        );
      } catch (error) {
        if (!silent) {
          setLoadError(
            error instanceof Error ? error.message : "Could not load events.",
          );
        }
      } finally {
        if (!silent) {
          setIsLoading(false);
        }
      }
    },
    [toDisplayEvent],
  );

  const loadEvents = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);

    try {
      const nextCalendars = await api.listCalendars();
      setCalendars(nextCalendars);

      const firstEditable =
        nextCalendars.find((calendar) => calendar.role !== "viewer") ??
        nextCalendars[0];

      if (!firstEditable) {
        setCalendarId(null);
        setVisibleIds([]);
        setEvents([]);
        return;
      }

      setCalendarId(firstEditable.id);
      const available = new Set(nextCalendars.map((calendar) => calendar.id));
      const saved = (savedCalendarIds.current ?? []).filter((id) =>
        available.has(id),
      );
      const initialVisible = saved.length > 0 ? saved : [firstEditable.id];
      setVisibleIds(initialVisible);
      await loadVisibleEvents(initialVisible);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Could not load events.");
    } finally {
      setIsLoading(false);
    }
  }, [loadVisibleEvents]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes]);

  const timeZoneRef = useRef(user.time_zone);
  useEffect(() => {
    if (timeZoneRef.current === user.time_zone) {
      return;
    }
    timeZoneRef.current = user.time_zone;
    setCursor(fromDateKey(zonedDateKey(new Date(), user.time_zone)));
  }, [user.time_zone]);

  // FLIP animation: only the toggled row slides between the groups.
  const rowRefs = useRef(new Map<string, HTMLElement>());
  const movingRow = useRef<{ id: string; top: number } | null>(null);

  useLayoutEffect(() => {
    const move = movingRow.current;
    movingRow.current = null;

    if (move) {
      const element = rowRefs.current.get(move.id);
      const delta = move.top - (element?.getBoundingClientRect().top ?? move.top);
      if (element && Math.abs(delta) > 1) {
        element.animate(
          [{ transform: `translateY(${delta}px)` }, { transform: "none" }],
          {
            // Longer travel gets more time so the speed feels constant.
            duration: Math.min(300 + Math.abs(delta) * 1.2, 1200),
            easing: "cubic-bezier(0.25, 0.8, 0.3, 1)",
          },
        );
      }
    }
  }, [visibleIds, calendars]);

  const toggleCalendarVisible = (calendar: Calendar) => {
    const nextVisible = visibleIds.includes(calendar.id)
      ? visibleIds.filter((id) => id !== calendar.id)
      : [...visibleIds, calendar.id];
    movingRow.current = {
      id: calendar.id,
      top: rowRefs.current.get(calendar.id)?.getBoundingClientRect().top ?? 0,
    };
    setVisibleIds(nextVisible);
    setCalendarId(calendar.id);
    void updateCalendarPreferences({ visible_calendar_ids: nextVisible }).catch(
      () => undefined,
    );
    void loadVisibleEvents(nextVisible);
  };

  const refreshCalendars = useCallback(
    async (preferredId?: string, silent = false) => {
      if (!silent) {
        setLoadError(null);
      }

      try {
        const nextCalendars = await api.listCalendars();
        setCalendars((current) =>
          JSON.stringify(current) === JSON.stringify(nextCalendars)
            ? current
            : nextCalendars,
        );

        const activeId = preferredId ?? calendarId;
        const active =
          nextCalendars.find((calendar) => calendar.id === activeId) ??
          nextCalendars.find((calendar) => calendar.role !== "viewer") ??
          nextCalendars[0];

        if (!active) {
          setCalendarId(null);
          setVisibleIds([]);
          setEvents([]);
          return;
        }

        setCalendarId(active.id);

        const stillVisible = nextCalendars
          .filter((calendar) => visibleIds.includes(calendar.id))
          .map((calendar) => calendar.id);
        // Keep an explicit "nothing selected" choice; only auto-select when the
        // user had no calendars before (first calendar created or shared).
        const nextVisible =
          stillVisible.length > 0
            ? stillVisible
            : preferredId || calendars.length === 0
              ? [active.id]
              : [];
        setVisibleIds(nextVisible);

        await Promise.all([
          loadVisibleEvents(nextVisible, silent),
          loadNotes(silent),
        ]);
      } catch (error) {
        if (!silent) {
          setLoadError(
            error instanceof Error ? error.message : "Could not load calendars.",
          );
        }
      }
    },
    [calendarId, calendars, visibleIds, loadVisibleEvents, loadNotes],
  );

  // Background refresh: picks up calendars and events changed by other users
  // (roles, names, times) without touching the user's selections; the FLIP row
  // animation only runs on explicit toggles.
  // shortcut: 5s polling, not push; replace with SSE/websockets if scale demands it.
  const isPollingRef = useRef(false);
  useEffect(() => {
    const interval = setInterval(() => {
      if (isPollingRef.current || document.hidden) {
        return;
      }
      isPollingRef.current = true;
      void refreshCalendars(undefined, true).finally(() => {
        isPollingRef.current = false;
      });
    }, 5000);
    return () => clearInterval(interval);
  }, [refreshCalendars]);

  const editingCalendar =
    calendars.find((calendar) => calendar.id === editingCalendarId) ?? null;

  // Visible calendars first, alphabetical order within each group.
  const sortedCalendars = useMemo(
    () =>
      [...calendars].sort((a, b) => {
        const byVisible =
          Number(!visibleIds.includes(a.id)) - Number(!visibleIds.includes(b.id));
        return byVisible || a.name.localeCompare(b.name);
      }),
    [calendars, visibleIds],
  );
  const calendarsById = useMemo(
    () => new Map(calendars.map((calendar) => [calendar.id, calendar])),
    [calendars],
  );
  const listedCalendars = useMemo(() => {
    const query = calendarListQuery.trim().toLocaleLowerCase();
    return query
      ? sortedCalendars.filter((calendar) =>
          calendar.name.toLocaleLowerCase().includes(query),
        )
      : sortedCalendars;
  }, [sortedCalendars, calendarListQuery]);

  const handleCreateCalendar = async (name: string, color: EventColor) => {
    try {
      const created = await api.createCalendar({ name, color });
      setIsCreatingCalendar(false);
      await refreshCalendars(created.id);
      notify.success("Calendar created.");
    } catch (error) {
      notify.error(
        error instanceof Error ? error.message : "Could not create the calendar.",
      );
    }
  };

  const handleViewChange = useCallback((nextView: CalendarView) => {
    setView(nextView);
    try {
      localStorage.setItem("calendar.default-view", nextView);
    } catch {
      // Private mode can block storage; the view is still saved on the account.
    }
    void updateCalendarPreferences({ calendar_view: nextView }).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!pendingMove) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isApplyingMove) {
        setPendingMove(null);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [pendingMove, isApplyingMove]);

  // Default calendar for the event form: the event's own calendar when editing;
  // otherwise the single visible calendar, the last one used this session, or
  // the alphabetically first one.
  const defaultEventCalendarId = useMemo(() => {
    const editable = calendars.filter((calendar) => calendar.role !== "viewer");
    if (editor?.mode === "edit") {
      const own = editable.find((calendar) => calendar.id === editor.event.calendar_id);
      if (own) {
        return own.id;
      }
    }

    const visibleEditable = editable.filter((calendar) => visibleIds.includes(calendar.id));
    const candidates = visibleEditable.length > 0 ? visibleEditable : editable;
    if (candidates.length === 0) {
      return null;
    }
    if (candidates.length === 1) {
      return candidates[0].id;
    }
    const lastUsed = candidates.find((calendar) => calendar.id === lastEventCalendarId);
    if (lastUsed) {
      return lastUsed.id;
    }
    return [...candidates].sort((a, b) => a.name.localeCompare(b.name))[0].id;
  }, [calendars, visibleIds, lastEventCalendarId, editor]);

  const draftEvent = useMemo<CalendarEvent | null>(() => {
    if (!createDraft || !createPreview) {
      return null;
    }

    return {
      id: DRAFT_EVENT_ID,
      calendar_id: createDraft.calendar_id,
      title: createPreview.title,
      date: createPreview.date,
      end_date: createPreview.date,
      start: createPreview.all_day ? null : createPreview.start,
      end: createPreview.all_day ? null : createPreview.end,
      all_day: createPreview.all_day,
      color: createPreview.color,
      recurrence: "none",
      recurrence_until: null,
      recurrence_exdates: [],
      notes: null,
      attachments: [],
      created_by_email: null,
    };
  }, [createDraft, createPreview]);

  const expandedVisibleEvents = useMemo(
    () => expandRecurringEvents(events, viewRangeStart, viewRangeEnd),
    [events, viewRangeStart, viewRangeEnd],
  );

  const visibleEvents = useMemo(() => {
    if (
      draftEvent &&
      draftEvent.date >= viewRangeStart &&
      draftEvent.date <= viewRangeEnd
    ) {
      return [...expandedVisibleEvents, draftEvent];
    }
    return expandedVisibleEvents;
  }, [draftEvent, expandedVisibleEvents, viewRangeStart, viewRangeEnd]);

  const visibleNotes = useMemo(
    () =>
      notes.filter(
        (note) =>
          !note.hidden &&
          note.week_start === noteWeekStart &&
          visibleIds.includes(note.calendar_id),
      ),
    [notes, noteWeekStart, visibleIds],
  );

  // The API returns notes whose week overlaps the view range; filter out notes
  // left over from a previous range until the new fetch resolves.
  const noteWeekMin = toDateKey(addDays(fromDateKey(viewRangeStart), -6));
  const viewedNotes = useMemo(
    () =>
      notes
        .filter(
          (note) =>
            note.week_start >= noteWeekMin &&
            note.week_start <= viewRangeEnd &&
            visibleIds.includes(note.calendar_id),
        )
        .sort(
          (a, b) =>
            b.created_at.localeCompare(a.created_at) ||
            b.week_start.localeCompare(a.week_start) ||
            b.x - a.x ||
            b.id.localeCompare(a.id),
        ),
    [notes, noteWeekMin, viewRangeEnd, visibleIds],
  );
  const listedNotes = useMemo(() => {
    const query = noteListQuery.trim().toLocaleLowerCase();
    return query
      ? viewedNotes.filter(
          (note) =>
            note.title.toLocaleLowerCase().includes(query) ||
            note.notes.toLocaleLowerCase().includes(query) ||
            (calendarsById.get(note.calendar_id)?.name ?? "")
              .toLocaleLowerCase()
              .includes(query),
        )
      : viewedNotes;
  }, [viewedNotes, noteListQuery, calendarsById]);

  const clearAutoSearch = useCallback(() => {
    if (searchDebounceRef.current !== null) {
      window.clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
  }, []);

  const closeSearchOptions = useCallback(() => {
    if (searchOptionsRef.current) {
      searchOptionsRef.current.open = false;
    }
    setSearchOptionsOpen(false);
    setSearchCalendarOpen(false);
  }, []);

  const deactivateSearch = useCallback(() => {
    clearAutoSearch();
    searchActiveRef.current = false;
    searchRequestRef.current += 1;
    setIsSearchActive(false);
    setSearchResults(null);
    setSearchError(null);
  }, [clearAutoSearch]);

  const runSearch = useCallback(async () => {
    if (!searchActiveRef.current) {
      return;
    }
    if (searchInFlightRef.current) {
      searchRequestRef.current += 1;
      return;
    }

    searchInFlightRef.current = true;
    const requestId = ++searchRequestRef.current;
    const {
      searchText,
      searchCalendar,
      searchStart,
      searchEnd,
      searchTypes,
      visibleIds,
    } = searchCriteriaRef.current;

    try {
      if (searchStart && searchEnd && searchStart > searchEnd) {
        throw new Error("The end date must be on or after the start date.");
      }

      const activeTypes: SearchType[] =
        searchTypes.length > 0 ? searchTypes : ["event", "note"];
      const from = searchStart || searchEnd;
      const to = searchEnd || searchStart;
      // shortcut: poll all accessible events and notes every 2s; add API-side
      // search if load grows.
      const [allEvents, allNotes] = await Promise.all([
        activeTypes.includes("event")
          ? api.listEvents().then((items) => items.map(toDisplayEvent))
          : Promise.resolve([]),
        activeTypes.includes("note")
          ? api.listNotes(undefined, {
              start: from || undefined,
              end: to || undefined,
            })
          : Promise.resolve([]),
      ]);
      const rangeEvents =
        from && to ? expandRecurringEvents(allEvents, from, to) : allEvents;
      const calendarIds =
        searchCalendar === "all"
          ? null
          : searchCalendar === "selected"
            ? new Set(visibleIds)
            : new Set([searchCalendar]);
      const query = searchText.trim().toLocaleLowerCase();

      if (requestId === searchRequestRef.current && searchActiveRef.current) {
        searchEventsRef.current = allEvents;
        const matchingEvents: SearchResult[] = rangeEvents
          .filter(
            (event) =>
              (!calendarIds || calendarIds.has(event.calendar_id)) &&
              (!query || event.title.toLocaleLowerCase().includes(query)) &&
              (!from || event.end_date >= from) &&
              (!to || event.date <= to),
          )
          .sort(
            (a, b) =>
              a.date.localeCompare(b.date) ||
              (a.start ?? "").localeCompare(b.start ?? "") ||
              a.title.localeCompare(b.title),
          )
          .map((event) => ({ kind: "event" as const, event }));
        const matchingNotes: SearchResult[] = allNotes
          .filter(
            (note) =>
              (!calendarIds || calendarIds.has(note.calendar_id)) &&
              (!query ||
                note.title.toLocaleLowerCase().includes(query) ||
                note.notes.toLocaleLowerCase().includes(query)),
          )
          .sort(
            (a, b) =>
              a.week_start.localeCompare(b.week_start) ||
              a.title.localeCompare(b.title),
          )
          .map((note) => ({ kind: "note" as const, note }));
        setSearchResults(
          [...matchingEvents, ...matchingNotes].sort(
            (a, b) =>
              searchResultDate(a).localeCompare(searchResultDate(b)) ||
              Number(a.kind === "note") - Number(b.kind === "note") ||
              searchResultTitle(a).localeCompare(searchResultTitle(b)),
          ),
        );
        setSearchError(null);
      }
    } catch (error) {
      if (requestId === searchRequestRef.current && searchActiveRef.current) {
        setSearchResults([]);
        setSearchError(
          error instanceof Error
            ? error.message
            : "Could not search events and notes.",
        );
      }
    } finally {
      searchInFlightRef.current = false;
      if (requestId !== searchRequestRef.current && searchActiveRef.current) {
        void runSearch();
      }
    }
  }, [toDisplayEvent]);

  const startAutoSearch = () => {
    clearAutoSearch();
    searchDebounceRef.current = window.setTimeout(() => {
      searchDebounceRef.current = null;
      if (searchOptionsRef.current?.open) {
        return;
      }
      const wasActive = searchActiveRef.current;
      searchActiveRef.current = true;
      setIsSearchActive(true);
      if (wasActive) {
        void runSearch();
      }
    }, SEARCH_STEP_MS);
  };

  const handleSearch = (submitEvent: FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault();
    clearAutoSearch();
    searchActiveRef.current = true;
    searchRequestRef.current += 1;
    setIsSearchActive(true);
    setSearchResults(null);
    setSearchError(null);
    void runSearch();
  };

  const handleSearchTextChange = (value: string) => {
    setSearchText(value);
    closeSearchOptions();
    if (value.trim()) {
      startAutoSearch();
    } else {
      deactivateSearch();
    }
  };

  useEffect(() => {
    if (!isSearchActive || searchOptionsOpen) {
      return;
    }

    void runSearch();
    const interval = setInterval(() => {
      if (!document.hidden) {
        void runSearch();
      }
    }, 2000);
    return () => clearInterval(interval);
  }, [isSearchActive, searchOptionsOpen, runSearch]);

  const resetSearch = () => {
    clearAutoSearch();
    searchActiveRef.current = false;
    searchRequestRef.current += 1;
    closeSearchOptions();
    setSearchText("");
    setSearchTypes([]);
    setSearchCalendar("all");
    setSearchCalendarText("");
    setSearchStart("");
    setSearchEnd("");
    setIsSearchActive(false);
    setSearchResults(null);
    setSearchError(null);
    searchEventsRef.current = [];
  };

  useEffect(() => clearAutoSearch, [clearAutoSearch]);

  useEffect(() => {
    const dismissSearch = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        searchFormRef.current?.contains(event.target)
      ) {
        return;
      }
      if (!searchActiveRef.current && !searchOptionsRef.current?.open) {
        return;
      }

      closeSearchOptions();
      deactivateSearch();
    };

    document.addEventListener("pointerdown", dismissSearch);
    return () => document.removeEventListener("pointerdown", dismissSearch);
  }, [closeSearchOptions, deactivateSearch]);

  useEventReminders(events, user.time_zone);

  const handleEventDragChange = useCallback(
    (event: CalendarEvent | null) => setDraggingEvent(event),
    [],
  );

  useEffect(() => {
    if (!draggingEvent) {
      return;
    }

    const clearDraggingEvent = () => setDraggingEvent(null);
    window.addEventListener("dragend", clearDraggingEvent);
    return () => window.removeEventListener("dragend", clearDraggingEvent);
  }, [draggingEvent]);

  useEffect(() => {
    if (draggingEvent) {
      setIsDragHintLeaving(false);
      setShowDragHint(true);
      return;
    }

    if (!showDragHint) {
      return;
    }

    setIsDragHintLeaving(true);
    const timer = window.setTimeout(() => {
      setShowDragHint(false);
      setIsDragHintLeaving(false);
    }, 240);
    return () => window.clearTimeout(timer);
  }, [draggingEvent, showDragHint]);

  const navigate = (direction: -1 | 1) => {
    setCursor((current) => {
      if (view === "day") {
        return addDays(current, direction);
      }

      if (view === "week") {
        return addDays(current, direction * 7);
      }

      return addMonths(current, direction);
    });
  };


  const openCreateNote = useCallback(() => setNoteEditor({}), []);

  const openEditNote = useCallback((note: CalendarNote) => {
    setNoteEditor({ note });
  }, []);

  const openViewedNote = useCallback(
    (note: CalendarNote) => {
      if (view !== "week" || note.week_start !== noteWeekStart) {
        handleViewChange("week");
        setCursor(fromDateKey(note.week_start));
      }
      setNoteEditor({ note });
    },
    [handleViewChange, noteWeekStart, view],
  );

  const closeNoteEditor = useCallback(() => setNoteEditor(null), []);

  const handleSaveNote = useCallback(
    async (draft: CalendarNoteDraft, removedAttachmentIds: string[]) => {
      if (!noteEditor) {
        return;
      }

      if (noteEditor.note) {
        const updated = await api.updateNote(noteEditor.note.id, draft);
        for (const attachmentId of removedAttachmentIds) {
          await api.deleteAttachment(attachmentId);
        }
        const saved =
          removedAttachmentIds.length > 0
            ? {
                ...updated,
                attachments: updated.attachments.filter(
                  (attachment) => !removedAttachmentIds.includes(attachment.id),
                ),
              }
            : updated;
        setNotes((current) =>
          current.map((note) => (note.id === saved.id ? saved : note)),
        );
      } else {
        const saved = await api.createNote({
          ...draft,
          week_start: noteWeekStart,
          x: 0.4,
          y: (NOTE_GRID_HEIGHT - 112) / (2 * NOTE_GRID_HEIGHT),
          width: 0.2,
          height: 112,
        });
        setNotes((current) => [...current, saved]);
      }

      setNoteEditor(null);
      notify.success(noteEditor.note ? "Note saved." : "Note created.");
    },
    [noteEditor, noteWeekStart],
  );

  const handleMoveNote = useCallback(
    (id: string, position: Pick<CalendarNote, "x" | "y">) => {
      setNotes((current) =>
        current.map((note) => (note.id === id ? { ...note, ...position } : note)),
      );
      void api.updateNotePosition(id, position).catch((error: unknown) => {
        notify.error(error instanceof Error ? error.message : "Could not move note.");
        void loadNotes(true);
      });
    },
    [loadNotes],
  );

  const handleResizeNote = useCallback(
    (id: string, width: number, height: number) => {
      setNotes((current) =>
        current.map((note) => (note.id === id ? { ...note, width, height } : note)),
      );
      void api.updateNotePosition(id, { width, height }).catch((error: unknown) => {
        notify.error(error instanceof Error ? error.message : "Could not resize note.");
        void loadNotes(true);
      });
    },
    [loadNotes],
  );

  const handleToggleNoteHidden = useCallback(
    (note: CalendarNote) => {
      const current = notesRef.current.find((item) => item.id === note.id);
      const hidden = !(current ?? note).hidden;
      notesRef.current = notesRef.current.map((item) =>
        item.id === note.id ? { ...item, hidden } : item,
      );
      setNotes(notesRef.current);
      void api.setNoteHidden(note.id, { hidden }).catch((error: unknown) => {
        notify.error(error instanceof Error ? error.message : "Could not update note visibility.");
        void loadNotes(true);
      });
    },
    [loadNotes],
  );

  const handleQuickDeleteNote = useCallback(
    async (note: CalendarNote) => {
      if (!window.confirm(`Delete note “${note.title}”?`)) {
        return;
      }

      try {
        await api.deleteNote(note.id);
        setNotes((current) => current.filter((item) => item.id !== note.id));
        setNoteEditor((current) =>
          current?.note?.id === note.id ? null : current,
        );
        notify.success("Note deleted.");
      } catch (error) {
        notify.error(error instanceof Error ? error.message : "Could not delete the note.");
      }
    },
    [],
  );

  const handleDeleteNote = useCallback(async () => {
    if (!noteEditor?.note) {
      return;
    }

    await api.deleteNote(noteEditor.note.id);
    setNotes((current) =>
      current.filter((note) => note.id !== noteEditor.note?.id),
    );
    setNoteEditor(null);
    notify.success("Note deleted.");
  }, [noteEditor]);

  const openEdit = useCallback(
    (event: CalendarEvent) => {
      // shortcut: a series is edited/deleted as a whole; per-occurrence overrides
      // would need separate rows and a conflict policy.
      const series = event.series_id
        ? events.find((item) => item.id === event.series_id)
        : undefined;
      setEditor({
        mode: "edit",
        event: series ?? event,
        occurrenceDate: event.series_id ? event.date : undefined,
      });
    },
    [events],
  );

  const openSearchResult = (result: SearchResult) => {
    if (result.kind === "note") {
      handleViewChange("week");
      setCursor(fromDateKey(result.note.week_start));
      setNoteEditor({ note: result.note });
      return;
    }

    const event = result.event;
    const source = event.series_id
      ? searchEventsRef.current.find((item) => item.id === event.series_id)
      : event;
    if (!source) {
      return;
    }
    setEditor({
      mode: "edit",
      event: source,
      occurrenceDate: event.series_id
        ? event.occurrence_date ?? event.date
        : undefined,
    });
  };

  const handleSave = async (
    draft: EventDraft & { calendar_id: string },
    removedAttachmentIds: string[] = [],
  ) => {
    if (!editor) {
      return;
    }

    const targetCalendarId = draft.calendar_id;

    if (!targetCalendarId) {
      throw new Error("No calendar is available for your account.");
    }

    setLastEventCalendarId(targetCalendarId);

    if (editor.mode === "edit") {
      const updated = await api.updateEvent(
        editor.event.id,
        toPayload(draft, targetCalendarId),
      );

      for (const attachmentId of removedAttachmentIds) {
        await api.deleteAttachment(attachmentId);
      }

      const saved = toDisplayEvent(
        removedAttachmentIds.length > 0
          ? {
              ...updated,
              attachments: updated.attachments.filter(
                (attachment) => !removedAttachmentIds.includes(attachment.id),
              ),
            }
          : updated,
      );

      setEvents((current) =>
        current.map((event) => (event.id === saved.id ? saved : event)),
      );
    } else {
      const created = await api.createEvent(toPayload(draft, targetCalendarId));
      // Skip local append when the target calendar is currently hidden.
      if (!visibleIds.includes(targetCalendarId)) {
        setEditor(null);
        notify.success("Event created.");
        return;
      }
      setEvents((current) => [...current, toDisplayEvent(created)]);
    }

    setEditor(null);
    notify.success(editor.mode === "edit" ? "Event saved." : "Event created.");
  };

  const handleDelete = async (
    id: string,
    scope: DeleteScope = "all",
    occurrenceDate?: string,
  ) => {
    const series = events.find((event) => event.id === id);

    if (!series || series.recurrence === "none" || scope === "all") {
      await api.deleteEvent(id);
      setEvents((current) => current.filter((event) => event.id !== id));
      setEditor(null);
      notify.success("Event deleted.");
      return;
    }

    const occurrence = occurrenceDate ?? series.date;

    if (scope === "single") {
      const updated = await api.updateEvent(
        id,
        toPayload(
          {
            ...toEventDraft(series),
            recurrence_exdates: [...series.recurrence_exdates, occurrence],
          },
          series.calendar_id,
        ),
      );
      const displayed = toDisplayEvent(updated);
      setEvents((current) =>
        current.map((event) => (event.id === displayed.id ? displayed : event)),
      );
      notify.success("Occurrence removed.");
    } else if (occurrence === series.date) {
      await api.deleteEvent(id);
      setEvents((current) => current.filter((event) => event.id !== id));
      notify.success("Event deleted.");
    } else {
      const updated = await api.updateEvent(
        id,
        toPayload(
          {
            ...toEventDraft(series),
            recurrence_until: toDateKey(addDays(fromDateKey(occurrence), -1)),
            recurrence_exdates: series.recurrence_exdates.filter(
              (key) => key < occurrence,
            ),
          },
          series.calendar_id,
        ),
      );
      const displayed = toDisplayEvent(updated);
      setEvents((current) =>
        current.map((event) => (event.id === displayed.id ? displayed : event)),
      );
      notify.success("Future occurrences removed.");
    }

    setEditor(null);
  };

  const handleDeleteViewed = async (scope: DeleteScope) => {
    if (!viewedEvent) {
      return;
    }

    await handleDelete(
      viewedEvent.event.series_id ?? viewedEvent.event.id,
      scope,
      viewedEvent.event.series_id ? viewedEvent.event.date : undefined,
    );
    setViewedEvent(null);
  };

  const handleCreatePreviewChange = useCallback(
    (preview: EventCreatePreview) => setCreatePreview(preview),
    [],
  );

  const handleCreateCalendarChange = useCallback((calendarId: string) => {
    setCreateDraft((current) =>
      current ? { ...current, calendar_id: calendarId } : current,
    );
  }, []);

  const closeCreateDraft = useCallback(() => {
    setCreateDraft(null);
    setCreatePreview(null);
  }, []);

  const handleSaveCreateDraft = async (
    draft: EventDraft & { calendar_id: string },
  ) => {
    const created = await api.createEvent(toPayload(draft, draft.calendar_id));
    setLastEventCalendarId(draft.calendar_id);

    if (visibleIds.includes(draft.calendar_id)) {
      setEvents((current) => [...current, toDisplayEvent(created)]);
    }

    closeCreateDraft();
    notify.success("Event created.");
  };

  const handleDuplicateViewed = async () => {
    if (!viewedEvent) {
      return;
    }

    const source = viewedEvent.event;
    const draft: EventDraft = {
      ...toEventDraft(source),
      recurrence: "none",
      recurrence_until: null,
      recurrence_exdates: [],
    };
    const created = await api.createEvent(toPayload(draft, source.calendar_id));
    const uploaded: Attachment[] = [];

    try {
      for (const attachment of source.attachments) {
        const response = await fetch(api.attachmentUrl(attachment.id), {
          credentials: "include",
        });
        if (!response.ok) {
          throw new Error(`Could not copy attachment “${attachment.filename}”.`);
        }
        const blob = await response.blob();
        const file = new File([blob], attachment.filename, {
          type: attachment.content_type,
        });
        uploaded.push(await api.uploadAttachment(created.id, file));
      }
    } catch (duplicateError) {
      await api.deleteEvent(created.id).catch(() => undefined);
      throw duplicateError;
    }

    if (visibleIds.includes(source.calendar_id)) {
      setEvents((current) => [
        ...current,
        toDisplayEvent({ ...created, attachments: uploaded }),
      ]);
    }

    setViewedEvent(null);
    notify.success("Event duplicated.");
  };

  const handleMoveEvent = useCallback(
    async (event: CalendarEvent, schedule: EventSchedule) => {
      if (event.id === DRAFT_EVENT_ID) {
        setCreatePreview((current) =>
          current
            ? {
                ...current,
                date: schedule.date,
                start: schedule.start ?? current.start,
                end: schedule.end ?? current.end,
              }
            : current,
        );
        return;
      }

      if (event.series_id) {
        setMoveScope("all");
        setPendingMove({ occurrence: event, schedule });
        return;
      }

      // Optimistically move the event, then reconcile with the server.
      setEvents((current) =>
        current.map((item) => (item.id === event.id ? { ...item, ...schedule } : item)),
      );

      try {
        const saved = await api.updateEvent(
          event.id,
          toPayload(
            {
              ...toEventDraft(event),
              ...schedule,
            },
            event.calendar_id,
          ),
        );
        const displayed = toDisplayEvent(saved);
        setEvents((current) =>
          current.map((item) => (item.id === displayed.id ? displayed : item)),
        );
        notify.success("Event moved.");
      } catch (error) {
        setEvents((current) =>
          current.map((item) => (item.id === event.id ? event : item)),
        );
        notify.error(
          error instanceof Error ? error.message : "Could not reschedule the event.",
        );
      }
    },
    [toPayload, toDisplayEvent],
  );

  const handleMoveScope = async (scope: MoveScope) => {
    if (!pendingMove) {
      return;
    }

    const { occurrence, schedule } = pendingMove;
    const series = events.find((item) => item.id === occurrence.series_id);

    if (!series) {
      notify.error("Could not find the recurring event.");
      setPendingMove(null);
      return;
    }

    setIsApplyingMove(true);

    const delta = daysBetween(occurrence.date, schedule.date);
    const shiftedUntil = series.recurrence_until
      ? toDateKey(addDays(fromDateKey(series.recurrence_until), delta))
      : null;
    // Keep exceptions aligned with the shifted series so it cannot recreate an
    // occurrence on a date that was already detached.
    const shiftedExdates = series.recurrence_exdates.map((key) =>
      toDateKey(addDays(fromDateKey(key), delta)),
    );

    try {
      if (scope === "all" || (scope === "future" && occurrence.date === series.date)) {
        // shortcut: detached "only this" events are separate rows and do not follow
        // a series move; fold them into the series if that becomes important.
        const updated = toDisplayEvent(
          await api.updateEvent(
            series.id,
            toPayload(
              {
                ...toEventDraft(series),
                ...shiftEventByDays(series, delta),
                start: schedule.start,
                end: schedule.end,
                recurrence_until: shiftedUntil,
                recurrence_exdates: shiftedExdates,
              },
              series.calendar_id,
            ),
          ),
        );
        setEvents((current) =>
          current.map((item) => (item.id === updated.id ? updated : item)),
        );
      } else if (scope === "single") {
        const created = await api.createEvent(
          toPayload(
            {
              ...toEventDraft(series),
              date: schedule.date,
              end_date: schedule.end_date,
              start: schedule.start,
              end: schedule.end,
              recurrence: "none",
              recurrence_until: null,
              recurrence_exdates: [],
            },
            series.calendar_id,
          ),
        );
        const createdDisplay = toDisplayEvent(created);

        try {
          const updated = toDisplayEvent(
            await api.updateEvent(
              series.id,
              toPayload(
                {
                  ...toEventDraft(series),
                  recurrence_exdates: [...series.recurrence_exdates, occurrence.date],
                },
                series.calendar_id,
              ),
            ),
          );
          setEvents((current) => [
            ...current.map((item) => (item.id === updated.id ? updated : item)),
            createdDisplay,
          ]);
        } catch (error) {
          await api.deleteEvent(created.id).catch(() => undefined);
          throw error;
        }
      } else {
        const created = await api.createEvent(
          toPayload(
            {
              ...toEventDraft(series),
              date: schedule.date,
              end_date: schedule.end_date,
              start: schedule.start,
              end: schedule.end,
              recurrence_exdates: series.recurrence_exdates.filter(
                (key) => key !== schedule.date,
              ),
              recurrence_until: shiftedUntil,
            },
            series.calendar_id,
          ),
        );
        const createdDisplay = toDisplayEvent(created);

        try {
          const updated = toDisplayEvent(
            await api.updateEvent(
              series.id,
              toPayload(
                {
                  ...toEventDraft(series),
                  recurrence_until: toDateKey(
                    addDays(fromDateKey(occurrence.date), -1),
                  ),
                },
                series.calendar_id,
              ),
            ),
          );
          setEvents((current) => [
            ...current.map((item) => (item.id === updated.id ? updated : item)),
            createdDisplay,
          ]);
        } catch (error) {
          await api.deleteEvent(created.id).catch(() => undefined);
          throw error;
        }
      }

      setPendingMove(null);
      notify.success("Event moved.");
    } catch (error) {
      notify.error(
        error instanceof Error ? error.message : "Could not move the event.",
      );
    } finally {
      setIsApplyingMove(false);
    }
  };

  const handleAttachmentsChange = useCallback(
    (eventId: string, attachments: Attachment[]) => {
      setEvents((current) =>
        current.map((event) => (event.id === eventId ? { ...event, attachments } : event)),
      );
    },
    [],
  );

  const handleNoteAttachmentsChange = useCallback(
    (noteId: string, attachments: Attachment[]) => {
      setNotes((current) =>
        current.map((note) => (note.id === noteId ? { ...note, attachments } : note)),
      );
    },
    [],
  );

  const handleShowDay = (date: Date) => {
    setCursor(startOfDay(date));
    handleViewChange("day");
  };

  const editorKey = !editor
    ? "closed"
    : editor.mode === "edit"
      ? `edit-${editor.event.id}`
      : `create-${editor.date}-${editor.start}-${editor.allDay ? "allday" : "timed"}`;

  const openCreate = useCallback(
    (
      date: Date,
      startTime = "09:00",
      allDay = false,
      anchor?: { x: number; y: number },
    ) => {
      const startMinutes = Math.min(minutesFromTime(startTime), LAST_START_MINUTES);
      const endMinutes = Math.min(startMinutes + 60, LAST_END_MINUTES);

      if (!anchor) {
        setCursor(startOfDay(date));
        setEditor({
          mode: "create",
          date: toDateKey(date),
          start: minutesToTime(startMinutes),
          end: minutesToTime(endMinutes),
          allDay,
        });
        return;
      }

      if (!defaultEventCalendarId) {
        notify.error("You cannot create events in any of your calendars.");
        return;
      }
      const dateKey = toDateKey(date);
      const startValue = minutesToTime(startMinutes);
      const endValue = minutesToTime(endMinutes);
      setCreateDraft({
        calendar_id: defaultEventCalendarId,
        date: dateKey,
        start: startValue,
        end: endValue,
        all_day: allDay,
        anchor_x: anchor.x,
        anchor_y: anchor.y,
      });
      setCreatePreview({
        title: "",
        date: dateKey,
        start: startValue,
        end: endValue,
        all_day: allDay,
        color: "green",
      });
    },
    [defaultEventCalendarId],
  );

  const openCreateAllDay = useCallback(
    (date: Date, anchor?: { x: number; y: number }) => {
      openCreate(date, "09:00", true, anchor);
    },
    [openCreate],
  );

  const selectedSearchCalendar = calendars.find(
    (calendar) => calendar.id === searchCalendar,
  );
  const searchHasContent =
    Boolean(searchText || searchCalendarText || searchStart || searchEnd) ||
    searchTypes.length > 0 ||
    searchCalendar !== "all" ||
    isSearchActive ||
    searchOptionsOpen ||
    searchCalendarOpen;
  const matchingSearchCalendars = calendars.filter((calendar) =>
    calendar.name.toLocaleLowerCase().includes(searchCalendarText.trim().toLocaleLowerCase()),
  );

  const eventSearchForm = (
    <form
      ref={searchFormRef}
      className="header-search"
      onPointerDown={(event) => {
        if (
          event.target instanceof Node &&
          !searchOptionsRef.current?.contains(event.target)
        ) {
          closeSearchOptions();
        }
      }}
      onSubmit={(event) => void handleSearch(event)}
    >
      <div className="header-search-main">
        <input
          id="event-search-query"
          type="search"
          value={searchText}
          onChange={(event) => handleSearchTextChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder="Search events and notes"
          aria-label="Search events and notes"
          aria-busy={isSearchActive && searchResults === null}
        />
        <button
          type="button"
          className="header-search-clear"
          aria-label="Clear search"
          title="Clear search"
          disabled={!searchHasContent}
          onClick={resetSearch}
        >
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </button>
        <details
          ref={searchOptionsRef}
          className="header-search-options"
          onToggle={(event) => {
            setSearchOptionsOpen(event.currentTarget.open);
            if (!event.currentTarget.open) {
              setSearchCalendarOpen(false);
            }
          }}
        >
          <summary aria-label="More search options" title="More search options">
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </summary>
          <div className="header-search-menu">
            <div className="field header-search-types">
              <span className="field-label" id="event-search-type-label">
                Search types
              </span>
              <div
                className="header-search-type-options"
                role="group"
                aria-labelledby="event-search-type-label"
              >
                {(["event", "note"] as const).map((type) => (
                  <label
                    key={type}
                    className={`header-search-type-option${
                      searchTypes.includes(type) ? " is-selected" : ""
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={searchTypes.includes(type)}
                      onChange={() =>
                        setSearchTypes((current) =>
                          current.includes(type)
                            ? current.filter((item) => item !== type)
                            : [...current, type],
                        )
                      }
                    />
                    <span>{type === "event" ? "Events" : "Notes"}</span>
                  </label>
                ))}
              </div>
              <span className="header-search-types-hint-slot">
                {searchTypes.length === 0 && (
                  <span className="header-search-types-hint">
                    None selected searches both.
                  </span>
                )}
              </span>
            </div>
            <div className="field header-search-calendar">
              <span className="field-label" id="event-search-calendar-label">
                Calendar
              </span>
              <div className="calendar-select">
                <button
                  type="button"
                  className="calendar-select-toggle"
                  onClick={() => setSearchCalendarOpen((open) => !open)}
                  aria-haspopup="listbox"
                  aria-expanded={searchCalendarOpen}
                  aria-labelledby="event-search-calendar-label"
                >
                  {selectedSearchCalendar && (
                    <span
                      className={`calendar-dot event-${selectedSearchCalendar.color ?? "blue"}`}
                      aria-hidden="true"
                    />
                  )}
                  <span className="calendar-select-name">
                    {searchCalendar === "all"
                      ? "All calendars"
                      : searchCalendar === "selected"
                        ? "Selected calendars"
                        : selectedSearchCalendar?.name ?? "Calendar unavailable"}
                  </span>
                  {selectedSearchCalendar && (
                    <span className="calendar-select-role">
                      {selectedSearchCalendar.role}
                    </span>
                  )}
                  <span aria-hidden="true">▾</span>
                </button>
                {searchCalendarOpen && (
                  <div
                    className="calendar-select-menu header-search-calendar-menu"
                  >
                    <input
                      className="header-search-calendar-query"
                      type="search"
                      value={searchCalendarText}
                      onChange={(event) => setSearchCalendarText(event.target.value)}
                      placeholder="Search calendars"
                      aria-label="Search calendars"
                    />
                    <div
                      className="header-search-calendar-options"
                      role="listbox"
                      aria-labelledby="event-search-calendar-label"
                    >
                      <div role="group" aria-label="Calendar scope">
                        {(["all", "selected"] as const).map((scope) => (
                          <button
                            key={scope}
                            type="button"
                            role="option"
                            aria-selected={searchCalendar === scope}
                            className={`calendar-option${
                              searchCalendar === scope ? " is-selected" : ""
                            }`}
                            onClick={() => {
                              setSearchCalendar(scope);
                              setSearchCalendarOpen(false);
                              setSearchCalendarText("");
                            }}
                          >
                            <span className="calendar-select-name">
                              {scope === "all" ? "All calendars" : "Selected calendars"}
                            </span>
                          </button>
                        ))}
                      </div>
                      <div className="calendar-option-divider" role="separator" />
                      <div role="group" aria-label="Individual calendars">
                        {matchingSearchCalendars.length > 0 ? (
                          matchingSearchCalendars.map((calendar) => (
                            <button
                              key={calendar.id}
                              type="button"
                              role="option"
                              aria-selected={calendar.id === searchCalendar}
                              className={`calendar-option${
                                calendar.id === searchCalendar ? " is-selected" : ""
                              }`}
                              onClick={() => {
                                setSearchCalendar(calendar.id);
                                setSearchCalendarOpen(false);
                                setSearchCalendarText("");
                              }}
                            >
                              <span
                                className={`calendar-dot event-${calendar.color ?? "blue"}`}
                                aria-hidden="true"
                              />
                              <span className="calendar-select-name">{calendar.name}</span>
                              <span className="calendar-select-role">{calendar.role}</span>
                            </button>
                          ))
                        ) : (
                          <p className="header-search-calendar-empty">No calendars found.</p>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
            <div className="field">
              <label htmlFor="event-search-start">From</label>
              <input
                id="event-search-start"
                type="date"
                value={searchStart}
                onChange={(event) => setSearchStart(event.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="event-search-end">To</label>
              <input
                id="event-search-end"
                type="date"
                value={searchEnd}
                min={searchStart || undefined}
                onChange={(event) => setSearchEnd(event.target.value)}
              />
            </div>
            <div className="header-search-actions">
              <button
                type="button"
                className="btn header-search-action-btn"
                onClick={() => {
                  setSearchStart(viewRangeStart);
                  setSearchEnd(viewRangeEnd);
                }}
                title={`Use ${formatSearchDate(viewRangeStart)} – ${formatSearchDate(viewRangeEnd)}`}
              >
                Use date range from current view
              </button>
              <button
                type="button"
                className="btn header-search-action-btn"
                onClick={resetSearch}
              >
                Reset
              </button>
            </div>
          </div>
        </details>
      </div>
      {isSearchActive && !searchOptionsOpen && (
        <section className="header-search-results" aria-live="polite">
          <div className="event-search-results-head">
            <strong>
              {searchResults === null
                ? "Searching…"
                : `${searchResults.length} ${
                    searchResults.length === 1 ? "result" : "results"
                  }`}
            </strong>
          </div>
          {searchError && <p className="event-search-error" role="alert">{searchError}</p>}
          {searchResults?.length === 0 && !searchError && (
            <p className="event-search-empty">No results found.</p>
          )}
          {searchResults?.map((result) => {
            const calendar = calendarsById.get(
              result.kind === "event"
                ? result.event.calendar_id
                : result.note.calendar_id,
            );
            const calendarLabel = (owner?: string) => (
              <span className="event-search-result-calendar">
                <span
                  className={`calendar-dot event-${calendar?.color ?? "blue"}`}
                  aria-hidden="true"
                />
                <span className="event-search-calendar-name">
                  {calendar?.name ?? "Unknown calendar"}
                </span>
                {owner && <span className="event-search-owner">{owner}</span>}
              </span>
            );

            if (result.kind === "note") {
              const weekEnd = toDateKey(
                addDays(fromDateKey(result.note.week_start), 6),
              );
              return (
                <button
                  type="button"
                  className="event-search-result"
                  key={`note-${result.note.id}`}
                  onClick={() => openSearchResult(result)}
                >
                  <span className="event-search-result-details">
                    <span className="event-search-result-name">
                      <span className="event-search-type">Note</span>
                      <strong>{result.note.title}</strong>
                    </span>
                    {result.note.notes && (
                      <span className="event-search-result-snippet">
                        {result.note.notes}
                      </span>
                    )}
                    {calendarLabel()}
                  </span>
                  <span className="event-search-result-time">
                    <span>
                      {formatSearchDate(result.note.week_start)} – {formatSearchDate(weekEnd)}
                    </span>
                  </span>
                </button>
              );
            }

            const event = result.event;
            return (
              <button
                type="button"
                className="event-search-result"
                key={`event-${event.id}`}
                onClick={() => openSearchResult(result)}
              >
                <span className="event-search-result-details">
                  <span className="event-search-result-name">
                    <span className="event-search-type">Event</span>
                    <span
                      className={`calendar-dot event-${event.color}`}
                      aria-hidden="true"
                    />
                    <strong>{event.title}</strong>
                  </span>
                  {calendarLabel(event.created_by_email ?? "Unknown owner")}
                </span>
                <span className="event-search-result-time">
                  <span>
                    {formatSearchDate(event.date)}
                    {event.end_date !== event.date &&
                      ` – ${formatSearchDate(event.end_date)}`}
                  </span>
                  <span>{formatEventTimeRange(event)}</span>
                </span>
              </button>
            );
          })}
        </section>
      )}
    </form>
  );

  return (
    <div className="calendar-page">
      <CalendarHeader
        cursor={cursor}
        view={view}
        isDraggingEvent={draggingEvent !== null}
        onNavigate={navigate}
        onToday={() => setCursor(fromDateKey(zonedDateKey(new Date(), user.time_zone)))}
        onViewChange={handleViewChange}
        onNew={() => openCreate(cursor)}
        onNewNote={openCreateNote}
        onInvitationHandled={() => void refreshCalendars()}
        search={eventSearchForm}
      />

      <main className="app-main">
        <aside className="calendar-side">
          <MiniCalendar
            cursor={cursor}
            view={view}
            timeZone={user.time_zone}
            isDraggingEvent={draggingEvent !== null}
            onSelect={(date) => setCursor(startOfDay(date))}
          />

          {showDragHint && (
            <p
              className={`drag-hint${isDragHintLeaving ? " is-leaving" : ""}`}
              role="status"
            >
              <span className="drag-hint-icon" aria-hidden="true">
                ⇄
              </span>
              <span className="drag-hint-text">
                While dragging: use the <strong>mini-calendar</strong> arrows to
                change month, hover a day to jump to that date, or the{" "}
                <strong>Today</strong> button to jump to today.
              </span>
            </p>
          )}

          <div className="calendar-list">
            <div className="calendar-list-head">
              <span className="calendar-list-title">All calendars</span>
              <button
                type="button"
                className="calendar-add-btn"
                aria-label="New calendar"
                title="New calendar"
                onClick={() => setIsCreatingCalendar(true)}
              >
                +
              </button>
            </div>
            <SidebarListSearch
              value={calendarListQuery}
              onChange={setCalendarListQuery}
              placeholder="Search calendars"
              ariaLabel="Search all calendars"
            />
            {listedCalendars.length === 0 && (
              <p className="sidebar-list-empty">No calendars found.</p>
            )}
            {listedCalendars.map((calendar) => {
              const isVisible = visibleIds.includes(calendar.id);
              return (
                <div
                  key={calendar.id}
                  role="button"
                  tabIndex={0}
                  className={`calendar-row${isVisible ? " is-selected" : ""}`}
                  ref={(element) => {
                    if (element) {
                      rowRefs.current.set(calendar.id, element);
                    } else {
                      rowRefs.current.delete(calendar.id);
                    }
                  }}
                  title={isVisible ? `Hide ${calendar.name}` : `Show ${calendar.name}`}
                  onClick={() => toggleCalendarVisible(calendar)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      toggleCalendarVisible(calendar);
                    }
                  }}
                >
                  <span
                    className={`calendar-radio event-${calendar.color ?? "blue"}`}
                    aria-hidden="true"
                  />
                  <span className="current-calendar-name">{calendar.name}</span>
                  <span className="calendar-role">{calendar.role}</span>
                  <button
                    type="button"
                    className="calendar-more"
                    aria-label={`Edit ${calendar.name}`}
                    title="Edit calendar"
                    onClick={(event) => {
                      event.stopPropagation();
                      setEditingCalendarId(calendar.id);
                    }}
                  >
                    ⋮
                  </button>
                </div>
              );
            })}
          </div>

          <div className="note-list">
            <div className="note-list-head">
              <span className="note-list-title">Notes in view</span>
              <span className="note-list-count">{listedNotes.length}</span>
            </div>
            <SidebarListSearch
              value={noteListQuery}
              onChange={setNoteListQuery}
              placeholder="Search notes"
              ariaLabel="Search notes in view"
            />
            {listedNotes.length === 0 ? (
              <p className="sidebar-list-empty">
                {noteListQuery.trim() ? "No matching notes." : "No notes in this view."}
              </p>
            ) : (
              listedNotes.map((note) => {
                const calendar = calendarsById.get(note.calendar_id);
                const canEdit = calendar?.role !== "viewer";
                return (
                  <div
                    key={note.id}
                    className={`viewed-note note-color-${note.color}${
                      note.hidden ? " is-hidden" : ""
                    }`}
                  >
                    <button
                      type="button"
                      className="viewed-note-open"
                      title={`Edit note: ${note.title}`}
                      onClick={() => openViewedNote(note)}
                    >
                      <span className="viewed-note-title">{note.title}</span>
                      <span className="viewed-note-calendar">
                        <span
                          className={`calendar-dot event-${calendar?.color ?? "blue"}`}
                          aria-hidden="true"
                        />
                        {calendar?.name ?? "Calendar unavailable"}
                      </span>
                    </button>
                    <div className="viewed-note-actions">
                      <button
                        type="button"
                        className="note-icon-btn"
                        aria-label={`${note.hidden ? "Show" : "Hide"} note: ${note.title}`}
                        title={
                          note.hidden
                            ? "Show in week view"
                            : "Hide from week view"
                        }
                        disabled={!canEdit}
                        onClick={() => handleToggleNoteHidden(note)}
                      >
                        <EyeIcon hidden={note.hidden} />
                      </button>
                      <button
                        type="button"
                        className="note-icon-btn is-danger"
                        aria-label={`Delete note: ${note.title}`}
                        title="Delete note"
                        disabled={!canEdit}
                        onClick={() => void handleQuickDeleteNote(note)}
                      >
                        <TrashIcon />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="sidebar-user">
            <button
              type="button"
              className="user-open"
              onClick={() => setSettingsOpen(true)}
              title="Open profile"
            >
              {user.avatar_url ? (
                <img
                  className="user-avatar user-avatar-image"
                  src={api.avatarUrl(user.avatar_url)}
                  alt=""
                  aria-hidden="true"
                />
              ) : (
                <span className="user-avatar" aria-hidden="true">
                  {initial}
                </span>
              )}
              <span className="user-meta">
                <span className="user-name" title={displayName}>
                  {displayName}
                </span>
                <span className="user-email" title={user.email}>
                  {user.email}
                </span>
              </span>
            </button>
            <button
              type="button"
              className="logout-btn"
              onClick={onLogout}
              aria-label="Log out"
              title="Log out"
            >
              <LogoutIcon />
            </button>
          </div>
        </aside>

        {isLoading && events.length === 0 ? (
          <div className="state-panel" role="status">
            <span className="spinner" aria-hidden="true" />
            <p>Loading your calendar…</p>
          </div>
        ) : loadError && events.length === 0 ? (
          <div className="state-panel" role="alert">
            <h2>Couldn’t load events</h2>
            <p>{loadError}</p>
            <button type="button" className="btn btn-primary" onClick={() => void loadEvents()}>
              Try again
            </button>
          </div>
        ) : (
          <div className="calendar-shell">
            {loadError && (
              <div className="load-banner" role="alert">
                <span>{loadError}</span>
                <button type="button" onClick={() => void loadEvents()}>
                  Retry
                </button>
              </div>
            )}

            {events.length === 0 && (
              <div className="empty-banner">
                <span className="paw-print" aria-hidden="true" />
                <span>No events yet — click a day or a time slot to create one.</span>
              </div>
            )}

            {view === "month" ? (
              <MonthView
                cursor={cursor}
                events={visibleEvents}
                calendarsById={calendarsById}
                timeZone={user.time_zone}
                onCreate={(date, anchor) => openCreate(date, "09:00", false, anchor)}
                onView={(event, anchor) => setViewedEvent({ event, anchor })}
                onShowDay={handleShowDay}
                onMoveEvent={handleMoveEvent}
                onEventDragChange={handleEventDragChange}
                onNavigateMonth={navigate}
              />
            ) : (
              <TimeGridView
                days={days}
                events={visibleEvents}
                notes={visibleNotes}
                calendarsById={calendarsById}
                timeZone={user.time_zone}
                onCreate={(date, start, anchor) => openCreate(date, start, false, anchor)}
                onCreateAllDay={openCreateAllDay}
                onEditNote={openEditNote}
                onToggleNoteHidden={handleToggleNoteHidden}
                onDeleteNote={(note) => void handleQuickDeleteNote(note)}
                onMoveNote={handleMoveNote}
                onResizeNote={handleResizeNote}
                onView={(event, anchor) => setViewedEvent({ event, anchor })}
                onMoveEvent={handleMoveEvent}
                onEventDragChange={handleEventDragChange}
                onNavigateWeek={navigate}
              />
            )}
          </div>
        )}
      </main>

      {editor && (
        <EventModal
          key={editorKey}
          editor={editor}
          calendars={calendars}
          defaultCalendarId={defaultEventCalendarId}
          onClose={() => setEditor(null)}
          onSave={handleSave}
          onDelete={handleDelete}
          onAttachmentsChange={handleAttachmentsChange}
        />
      )}

      {createDraft && (
        <EventCreatePopover
          key={`create-${createDraft.date}-${createDraft.start}-${createDraft.all_day ? "allday" : "timed"}-${createDraft.anchor_x}-${createDraft.anchor_y}`}
          draft={createDraft}
          preview={createPreview}
          calendars={calendars}
          isDragging={draggingEvent?.id === DRAFT_EVENT_ID}
          onClose={closeCreateDraft}
          onCalendarChange={handleCreateCalendarChange}
          onPreviewChange={handleCreatePreviewChange}
          onSave={handleSaveCreateDraft}
        />
      )}

      {viewedEvent && (
        <EventPreviewModal
          event={viewedEvent.event}
          anchor={viewedEvent.anchor}
          calendar={calendarsById.get(viewedEvent.event.calendar_id)}
          onClose={() => setViewedEvent(null)}
          onEdit={() => {
            openEdit(viewedEvent.event);
            setViewedEvent(null);
          }}
          onDuplicate={handleDuplicateViewed}
          onDelete={handleDeleteViewed}
        />
      )}

      {noteEditor && (
        <NoteModal
          key={noteEditor.note?.id ?? "new-note"}
          note={
            noteEditor.note
              ? (notes.find((note) => note.id === noteEditor.note?.id) ??
                noteEditor.note)
              : undefined
          }
          calendars={calendars}
          defaultCalendarId={defaultEventCalendarId}
          onClose={closeNoteEditor}
          onSave={handleSaveNote}
          onDelete={handleDeleteNote}
          onToggleHidden={() => {
            if (noteEditor.note) {
              handleToggleNoteHidden(noteEditor.note);
            }
          }}
          onAttachmentsChange={handleNoteAttachmentsChange}
        />
      )}

      {pendingMove && (
        <div
          className="modal-overlay"
          onMouseDown={(mouseEvent) => {
            if (!isApplyingMove && mouseEvent.target === mouseEvent.currentTarget) {
              setPendingMove(null);
            }
          }}
        >
          <div
            className="modal confirm-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="move-modal-title"
          >
            <div className="confirm-dialog-head">
              <span className="confirm-dialog-icon is-info" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
                  <path d="M12 1.5 8.5 5H11v6H5V8.5L1.5 12 5 15.5V13h6v6H8.5L12 22.5 15.5 19H13v-6h6v2.5L22.5 12 19 8.5V11h-6V5h2.5L12 1.5Z" />
                </svg>
              </span>
              <div>
                <h2 className="modal-title" id="move-modal-title">
                  Move recurring event?
                </h2>
                <p className="confirm-dialog-subtitle">
                  <span
                    className={`confirm-event-dot event-${pendingMove.occurrence.color}`}
                    aria-hidden="true"
                  />
                  <span>{pendingMove.occurrence.title}</span>
                  <span>· {RECURRENCE_LABELS[pendingMove.occurrence.recurrence]}</span>
                  <span>· {formatShortDate(pendingMove.occurrence.date)}</span>
                </p>
              </div>
            </div>

            <div className="confirm-dialog-body">
              <p className="confirm-message is-info">
                Choose which occurrences should move.
              </p>

              <div
                className="confirm-options is-info"
                role="radiogroup"
                aria-label="Move scope"
              >
                <label
                  className={`confirm-option${moveScope === "all" ? " is-selected" : ""}`}
                >
                  <input
                    type="radio"
                    name="move-scope"
                    value="all"
                    checked={moveScope === "all"}
                    onChange={() => setMoveScope("all")}
                  />
                  <span>
                    <span className="confirm-option-title">All occurrences</span>
                    <span className="confirm-option-hint">Shift the entire series.</span>
                  </span>
                </label>

                <label
                  className={`confirm-option${
                    moveScope === "future" ? " is-selected" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name="move-scope"
                    value="future"
                    checked={moveScope === "future"}
                    onChange={() => setMoveScope("future")}
                  />
                  <span>
                    <span className="confirm-option-title">
                      This and later occurrences
                    </span>
                    <span className="confirm-option-hint">
                      Keep earlier occurrences where they are.
                    </span>
                  </span>
                </label>

                <label
                  className={`confirm-option${
                    moveScope === "single" ? " is-selected" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name="move-scope"
                    value="single"
                    checked={moveScope === "single"}
                    onChange={() => setMoveScope("single")}
                  />
                  <span>
                    <span className="confirm-option-title">Only this occurrence</span>
                    <span className="confirm-option-hint">
                      Detach this one from the series.
                    </span>
                  </span>
                </label>
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={isApplyingMove}
                onClick={() => setPendingMove(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={isApplyingMove}
                onClick={() => void handleMoveScope(moveScope)}
              >
                {isApplyingMove ? "Moving…" : "Move"}
              </button>
            </div>
          </div>
        </div>
      )}
      {settingsOpen && (
        <SettingsModal
          user={user}
          defaultView={view}
          onClose={() => setSettingsOpen(false)}
          onUserUpdated={onUserUpdated}
          onDefaultViewChange={handleViewChange}
        />
      )}
      {editingCalendar && (
        <div
          className="modal-overlay"
          onMouseDown={(mouseEvent) => {
            if (mouseEvent.target === mouseEvent.currentTarget) {
              setEditingCalendarId(null);
            }
          }}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={`Edit ${editingCalendar.name}`}
          >
            <div className="settings-body">
              <CalendarManager
                calendar={editingCalendar}
                onCalendarsChanged={refreshCalendars}
                onClose={() => setEditingCalendarId(null)}
              />
            </div>
          </div>
        </div>
      )}
      {isCreatingCalendar && (
        <CreateCalendarModal
          onClose={() => setIsCreatingCalendar(false)}
          onCreate={handleCreateCalendar}
        />
      )}
    </div>
  );
}

function SidebarListSearch({
  value,
  onChange,
  placeholder,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="sidebar-list-search-wrap">
      <input
        ref={inputRef}
        className="sidebar-list-search"
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
      />
      {value && (
        <button
          type="button"
          className="sidebar-list-search-clear"
          aria-label="Clear search"
          title="Clear search"
          onClick={() => {
            onChange("");
            inputRef.current?.focus();
          }}
        >
          ×
        </button>
      )}
    </div>
  );
}

function storedView(): CalendarView {
  try {
    const value = localStorage.getItem("calendar.default-view");
    if (value === "day" || value === "week" || value === "month") {
      return value;
    }
  } catch {
    // Storage can be unavailable in private mode.
  }

  return "week";
}
function formatShortDate(key: string): string {
  return fromDateKey(key).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function searchResultDate(result: SearchResult): string {
  return result.kind === "event" ? result.event.date : result.note.week_start;
}

function searchResultTitle(result: SearchResult): string {
  return result.kind === "event" ? result.event.title : result.note.title;
}

function formatSearchDate(key: string): string {
  return fromDateKey(key).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function LogoutIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="17"
      height="17"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="m16 17 5-5-5-5M21 12H9" />
    </svg>
  );
}

function CreateCalendarModal({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (name: string, color: EventColor) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [color, setColor] = useState<EventColor>("green");
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      return;
    }

    setIsSaving(true);
    await onCreate(trimmed, color);
    setIsSaving(false);
  };

  return (
    <div
      className="modal-overlay"
      onMouseDown={(mouseEvent) => {
        if (mouseEvent.target === mouseEvent.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="calendar-create-title">
        <div className="settings-head">
          <h2 className="modal-title" id="calendar-create-title">
            Create calendar
          </h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="field">
              <label htmlFor="calendar-create-name">Name</label>
              <input
                id="calendar-create-name"
                value={name}
                onChange={(changeEvent) => setName(changeEvent.target.value)}
                placeholder="My Calendar"
                maxLength={120}
                autoFocus
                required
              />
            </div>
            <div className="field">
              <span className="field-label">Color</span>
              <div className="color-row" role="group" aria-label="Calendar color">
                {EVENT_COLORS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`color-swatch${color === option.value ? " is-selected" : ""}`}
                    style={{ background: option.hex }}
                    aria-label={option.label}
                    aria-pressed={color === option.value}
                    onClick={() => setColor(option.value)}
                  />
                ))}
              </div>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={isSaving}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={isSaving || !name.trim()}>
              {isSaving ? "Creating…" : "Create"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
