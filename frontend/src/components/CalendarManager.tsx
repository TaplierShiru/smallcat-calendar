import { useCallback, useEffect, useState, type FormEvent } from "react";

import { api } from "../lib/api";
import { EVENT_COLORS } from "../lib/colors";
import { notify } from "../lib/notifications";
import type {
  Calendar,
  CalendarInvitation,
  CalendarMember,
  EventColor,
  MemberRole,
} from "../types";

interface CalendarManagerProps {
  calendar: Calendar | null;
  onCalendarsChanged: (preferredId?: string) => Promise<void>;
  onClose: () => void;
}

export function CalendarManager({
  calendar,
  onCalendarsChanged,
  onClose,
}: CalendarManagerProps) {
  const [name, setName] = useState("");
  const [color, setColor] = useState<EventColor>("green");
  const [members, setMembers] = useState<CalendarMember[]>([]);
  const [invitations, setInvitations] = useState<CalendarInvitation[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<MemberRole>("viewer");
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"general" | "members">("general");

  const selected = calendar;
  const isOwner = selected?.role === "owner";

  const loadPeople = useCallback(async (calendar: Calendar) => {
    const nextMembers = await api.listMembers(calendar.id);
    setMembers(nextMembers);

    if (calendar.role === "owner") {
      setInvitations(await api.listInvitations(calendar.id));
    } else {
      setInvitations([]);
    }
  }, []);

  useEffect(() => {
    if (!selected) {
      setName("");
      setMembers([]);
      setInvitations([]);
      return;
    }

    setName(selected.name);
    setColor((selected.color as EventColor) ?? "green");
    setInviteToken(null);
    setTab("general");

    let cancelled = false;
    setBusy(true);
    loadPeople(selected)
      .catch((loadError) => {
        if (!cancelled) {
          notify.error(
            loadError instanceof Error ? loadError.message : "Could not load the calendar.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setBusy(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [loadPeople, selected]);

  const run = async (
    action: () => Promise<void>,
    successMessage?: string,
  ) => {
    setBusy(true);
    try {
      await action();
      if (successMessage) {
        notify.success(successMessage);
      }
    } catch (actionError) {
      notify.error(
        actionError instanceof Error ? actionError.message : "The action failed.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || !isOwner) {
      return;
    }

    void run(async () => {
      await api.updateCalendar(selected.id, { name: name.trim(), color });
      await onCalendarsChanged(selected.id);
      onClose();
    }, "Calendar saved.");
  };

  const handleDelete = () => {
    if (!selected || !isOwner) {
      return;
    }
    if (
      !window.confirm(`Delete “${selected.name}” and all of its events?`)
    ) {
      return;
    }

    void run(async () => {
      await api.deleteCalendar(selected.id);
      await onCalendarsChanged();
    }, "Calendar deleted.");
  };

  const handleRoleChange = (member: CalendarMember, role: MemberRole) => {
    if (!selected) {
      return;
    }

    void run(async () => {
      const updated = await api.updateMember(selected.id, member.user.id, role);
      setMembers((current) =>
        current.map((item) => (item.user.id === updated.user.id ? updated : item)),
      );
    }, "Member role updated.");
  };

  const handleRemoveMember = (member: CalendarMember) => {
    if (!selected || !isOwner) {
      return;
    }

    const label = member.user.display_name || member.user.email;
    if (!window.confirm(`Remove ${label} from “${selected.name}”?`)) {
      return;
    }

    void run(async () => {
      await api.removeMember(selected.id, member.user.id);
      setMembers((current) => current.filter((item) => item.user.id !== member.user.id));
    }, "Member removed.");
  };

  const handleInvite = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || !inviteEmail.trim()) {
      return;
    }

    void run(async () => {
      const created = await api.createInvitation(selected.id, {
        email: inviteEmail.trim(),
        role: inviteRole,
      });
      setInviteToken(created.token);
      setInviteEmail("");
      setInvitations(await api.listInvitations(selected.id));
    }, "Invitation created.");
  };

  const handleRevoke = (invitation: CalendarInvitation) => {
    if (!selected) {
      return;
    }

    void run(async () => {
      await api.revokeInvitation(selected.id, invitation.id);
      setInvitations(await api.listInvitations(selected.id));
    }, "Invitation revoked.");
  };

  const copyToken = async () => {
    if (!inviteToken) {
      return;
    }

    try {
      await navigator.clipboard.writeText(inviteToken);
    } catch {
      // Clipboard access can be blocked; the token stays visible.
    }
  };

  return (
    <div className="manager-detail">
      {!selected ? (
        <p className="field-hint">No calendar selected.</p>
      ) : (
        <>
          <div className="manager-head">
            <h3>Edit calendar: {selected.name}</h3>
            <span className="manager-role">{selected.role}</span>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close"
              onClick={onClose}
            >
              ×
            </button>
          </div>

          <div className="manager-tabs" role="tablist" aria-label="Calendar sections">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "general"}
              className={tab === "general" ? "is-active" : ""}
              onClick={() => setTab("general")}
            >
              General
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "members"}
              className={tab === "members" ? "is-active" : ""}
              onClick={() => setTab("members")}
            >
              Members
            </button>
          </div>

          <div className="manager-panel" key={tab}>
            {tab === "general" &&
            (isOwner ? (
              <form className="manager-form" onSubmit={handleSave}>
                <div className="field">
                  <label htmlFor="calendar-name">Name</label>
                  <input
                    id="calendar-name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    maxLength={120}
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
                        className={`color-swatch${
                          color === option.value ? " is-selected" : ""
                        }`}
                        style={{ background: option.hex }}
                        aria-label={option.label}
                        aria-pressed={color === option.value}
                        onClick={() => setColor(option.value)}
                      />
                    ))}
                  </div>
                </div>
                <div className="manager-actions">
                  <button type="submit" className="btn btn-primary" disabled={busy}>
                    Save
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={handleDelete}
                    disabled={busy}
                  >
                    Delete calendar
                  </button>
                </div>
              </form>
            ) : (
              <p className="field-hint">Only the owner can change this calendar.</p>
            ))}

            {tab === "members" && (
            <>
              <section className="manager-section">
                <h4>Members</h4>
                {members.length === 0 ? (
                  <p className="field-hint">No members yet.</p>
                ) : (
                  members.map((member) => (
                    <div className="manager-row" key={member.user.id}>
                      <div className="manager-row-main">
                        <span>{member.user.display_name || member.user.email}</span>
                        <span className="manager-row-sub">{member.user.email}</span>
                      </div>
                      {isOwner ? (
                        <select
                          value={member.role}
                          onChange={(event) =>
                            handleRoleChange(
                              member,
                              event.target.value as MemberRole,
                            )
                          }
                          disabled={busy}
                          aria-label={`Role for ${member.user.email}`}
                        >
                          <option value="editor">Editor</option>
                          <option value="viewer">Viewer</option>
                        </select>
                      ) : (
                        <span className="manager-role">{member.role}</span>
                      )}
                      {isOwner && (
                        <button
                          type="button"
                          className="btn btn-delete"
                          onClick={() => handleRemoveMember(member)}
                          disabled={busy}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  ))
                )}
              </section>

              {isOwner && (
                <section className="manager-section">
                  <h4>Invitations</h4>
                  <form className="manager-invite" onSubmit={handleInvite}>
                    <input
                      type="email"
                      value={inviteEmail}
                      onChange={(event) => setInviteEmail(event.target.value)}
                      placeholder="person@example.com"
                      aria-label="Invite email"
                      required
                    />
                    <select
                      value={inviteRole}
                      onChange={(event) =>
                        setInviteRole(event.target.value as MemberRole)
                      }
                      aria-label="Invitation role"
                    >
                      <option value="editor">Editor</option>
                      <option value="viewer">Viewer</option>
                    </select>
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={busy || !inviteEmail.trim()}
                    >
                      Invite
                    </button>
                  </form>

                  {inviteToken && (
                    <div className="manager-token">
                      <p className="field-hint">Share this invitation token:</p>
                      <div className="manager-token-row">
                        <code>{inviteToken}</code>
                        <button type="button" className="btn" onClick={() => void copyToken()}>
                          Copy
                        </button>
                      </div>
                    </div>
                  )}

                  {invitations.length === 0 ? (
                    <p className="field-hint">No invitations yet.</p>
                  ) : (
                    invitations.map((invitation) => (
                      <div className="manager-row" key={invitation.id}>
                        <div className="manager-row-main">
                          <span>{invitation.email}</span>
                          <span className="manager-row-sub">
                            {invitation.role} · {invitation.status} · expires{" "}
                            {new Date(invitation.expires_at).toLocaleDateString()}
                          </span>
                        </div>
                        {invitation.status === "pending" && (
                          <button
                            type="button"
                            className="btn btn-delete"
                            onClick={() => handleRevoke(invitation)}
                            disabled={busy}
                          >
                            Revoke
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </section>
              )}
            </>
          )}
          </div>
        </>
      )}
    </div>
  );
}
