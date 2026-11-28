import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { notify } from "../lib/notifications";
import type { InvitationNotice, User } from "../types";

interface NotificationsBellProps {
  /** Called after an invitation is accepted so shared calendars reload. */
  onInvitationHandled: () => void;
}

function inviterName(user: User): string {
  return user.display_name?.trim() || user.username || user.email;
}

export function NotificationsBell({
  onInvitationHandled,
}: NotificationsBellProps) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<InvitationNotice[]>([]);
  const [busy, setBusy] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // shortcut: no polling or websockets; the list refreshes on load and after actions
    api
      .listMyInvitations()
      .then(setItems)
      .catch(() => setItems([]));
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  const reload = async () => {
    try {
      setItems(await api.listMyInvitations());
    } catch {
      setItems([]);
    }
  };

  const respond = async (invitation: InvitationNotice, accept: boolean) => {
    setBusy(true);
    try {
      if (accept) {
        const calendar = await api.acceptInvitation(invitation.id);
        notify.success(`You joined ${calendar.name}.`);
        onInvitationHandled();
      } else {
        await api.declineInvitation(invitation.id);
      }
      setItems((current) =>
        current.filter((item) => item.id !== invitation.id),
      );
    } catch (error) {
      notify.error(
        error instanceof Error ? error.message : "Something went wrong.",
      );
    } finally {
      setBusy(false);
    }
  };

  const clearAll = async () => {
    // shortcut: one decline request per invitation; add a bulk endpoint if lists grow
    setBusy(true);
    try {
      for (const item of items) {
        await api.declineInvitation(item.id);
      }
      setItems([]);
    } catch (error) {
      notify.error(
        error instanceof Error ? error.message : "Something went wrong.",
      );
      void reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bell-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`icon-btn bell-btn${items.length === 0 ? " is-empty" : ""}`}
        aria-label={
          items.length > 0
            ? `Notifications (${items.length} pending invitations)`
            : "No notifications"
        }
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <BellIcon />
        {items.length > 0 && <span className="bell-badge">{items.length}</span>}
      </button>

      {open && (
        <div className="bell-dropdown" role="menu">
          {items.length === 0 ? (
            <p className="bell-empty">No notifications</p>
          ) : (
            <>
              <ul className="bell-list">
                {items.map((item) => (
                  <li key={item.id} className="bell-item">
                    <span className="bell-message">
                      {inviterName(item.invited_by)} invited you to{" "}
                      <strong>{item.calendar_name}</strong> as {item.role}.
                    </span>
                    <span className="bell-actions">
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busy}
                        onClick={() => void respond(item, true)}
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        disabled={busy}
                        onClick={() => void respond(item, false)}
                      >
                        Decline
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="bell-clear"
                disabled={busy}
                onClick={() => void clearAll()}
              >
                Clear all
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function BellIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}
