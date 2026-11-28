import { useMemo, useState, type FocusEvent, type KeyboardEvent } from "react";

interface TimeZonePickerProps {
  id: string;
  value: string;
  onChange: (timeZone: string) => void;
}

const BASE_TIME_ZONES = Intl.supportedValuesOf("timeZone");
const offsetCache = new Map<string, string>();

type ZoneGroup = "gmt" | "region";

interface ZoneOption {
  zone: string;
  label: string;
  offset: string;
  group: ZoneGroup;
}

function zoneOffset(timeZone: string): string {
  const cached = offsetCache.get(timeZone);
  if (cached !== undefined) {
    return cached;
  }

  let label = "";
  try {
    label =
      new Intl.DateTimeFormat("en-US", {
        timeZone,
        timeZoneName: "shortOffset",
      })
        .formatToParts(new Date())
        .find((part) => part.type === "timeZoneName")?.value ?? "";
  } catch {
    // Keep the raw zone name visible if the browser rejects the value.
  }

  if (label === "GMT") {
    label = "GMT+0";
  }

  offsetCache.set(timeZone, label);
  return label;
}

function zoneLabel(timeZone: string): string {
  if (timeZone === "UTC" || timeZone === "Etc/UTC") {
    return "UTC";
  }
  if (timeZone.startsWith("Etc/GMT")) {
    return zoneOffset(timeZone);
  }
  return timeZone.replaceAll("_", " ");
}

function isFixedZone(timeZone: string): boolean {
  return (
    timeZone === "UTC" ||
    timeZone === "Etc/UTC" ||
    timeZone.startsWith("Etc/GMT")
  );
}

function offsetMinutes(label: string): number {
  const match = /^GMT([+-])(\d{1,2})(?::(\d{2}))?$/.exec(label);
  if (!match) {
    return 0;
  }
  const minutes = Number(match[2]) * 60 + Number(match[3] ?? 0);
  return match[1] === "-" ? -minutes : minutes;
}

function availableOptions(current: string): ZoneOption[] {
  const zones = new Set(BASE_TIME_ZONES);
  zones.add("UTC");
  if (current) {
    zones.add(current);
  }

  // Fixed-offset zones are not part of supportedValuesOf, but users search for them.
  for (let offset = 1; offset <= 14; offset += 1) {
    zones.add(`Etc/GMT-${offset}`);
  }
  for (let offset = 1; offset <= 12; offset += 1) {
    zones.add(`Etc/GMT+${offset}`);
  }

  return [...zones]
    .map(
      (zone): ZoneOption => ({
        zone,
        label: zoneLabel(zone),
        offset: zoneOffset(zone),
        group: isFixedZone(zone) ? "gmt" : "region",
      }),
    )
    .sort((left, right) => {
      if (left.group !== right.group) {
        return left.group === "gmt" ? -1 : 1;
      }
      if (left.zone === current) return -1;
      if (right.zone === current) return 1;
      if (left.group === "gmt") {
        return offsetMinutes(left.offset) - offsetMinutes(right.offset);
      }
      return left.label.localeCompare(right.label);
    });
}

export function TimeZonePicker({ id, value, onChange }: TimeZonePickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const options = useMemo(() => availableOptions(value), [value]);

  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    if (!search) {
      return options;
    }

    return options.filter(
      (option) =>
        option.zone.toLowerCase().includes(search) ||
        option.label.toLowerCase().includes(search) ||
        option.offset.toLowerCase().includes(search),
    );
  }, [options, query]);

  const groups = useMemo(
    () =>
      [
        {
          id: "gmt",
          title: "GMT offsets",
          options: filtered.filter((option) => option.group === "gmt"),
        },
        {
          id: "region",
          title: "Regions",
          options: filtered.filter((option) => option.group === "region"),
        },
      ].filter((group) => group.options.length > 0),
    [filtered],
  );

  const choose = (timeZone: string) => {
    onChange(timeZone);
    setOpen(false);
    setQuery("");
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setOpen(false);
      setQuery("");
      event.currentTarget.blur();
    } else if (event.key === "Enter" && open) {
      event.preventDefault();
      if (query.trim() && filtered[0]) {
        choose(filtered[0].zone);
      }
    }
  };

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
      return;
    }
    setOpen(false);
    setQuery("");
  };

  return (
    <div className="tz-picker" onBlur={handleBlur}>
      <input
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={`${id}-options`}
        autoComplete="off"
        className="tz-input"
        placeholder="Search city, region, or GMT offset"
        value={open ? query : zoneLabel(value)}
        onFocus={() => {
          setOpen(true);
          setQuery("");
        }}
        onClick={() => {
          if (!open) {
            setOpen(true);
            setQuery("");
          }
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onKeyDown={handleKeyDown}
      />

      {open && (
        <div className="tz-menu" id={`${id}-options`} role="listbox">
          {groups.map((group) => (
            <div
              className="tz-group"
              key={group.id}
              role="group"
              aria-labelledby={`${id}-${group.id}`}
            >
              <p className="tz-group-title" id={`${id}-${group.id}`}>
                {group.title}
              </p>
              {group.options.map((option) => (
                <button
                  key={option.zone}
                  type="button"
                  role="option"
                  aria-selected={option.zone === value}
                  className={`tz-option${option.zone === value ? " is-selected" : ""}`}
                  title={option.zone}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(option.zone)}
                >
                  <span className="tz-name">{option.label}</span>
                  {option.offset !== option.label && (
                    <span className="tz-offset">{option.offset}</span>
                  )}
                </button>
              ))}
            </div>
          ))}

          {filtered.length === 0 && (
            <p className="tz-empty">No matching time zones.</p>
          )}
        </div>
      )}
    </div>
  );
}
