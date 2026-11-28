import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";

import {
  api,
  changePassword,
  deleteAvatar,
  updateMe,
  uploadAvatar,
} from "../lib/api";
import type { CalendarView, User } from "../types";
import { notify } from "../lib/notifications";
import { TimeZonePicker } from "./TimeZonePicker";

interface SettingsModalProps {
  user: User;
  defaultView: CalendarView;
  onClose: () => void;
  onUserUpdated: (user: User) => void;
  onDefaultViewChange: (view: CalendarView) => void;
}

const MAX_AVATAR_BYTES = 10 * 1024 * 1024;
const AVATAR_TYPES = new Set([
  "image/avif",
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export function SettingsModal({
  user,
  defaultView,
  onClose,
  onUserUpdated,
  onDefaultViewChange,
}: SettingsModalProps) {
  const [displayName, setDisplayName] = useState(user.display_name ?? "");
  const [timeZone, setTimeZone] = useState(user.time_zone);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(
    () => ("Notification" in window ? Notification.permission : "unsupported"),
  );

  const avatarInitial = (user.display_name?.trim() || user.email)
    .charAt(0)
    .toUpperCase();
  const avatarSrc = user.avatar_url ? api.avatarUrl(user.avatar_url) : null;

  useEffect(() => {
    setDisplayName(user.display_name ?? "");
  }, [user.display_name]);

  useEffect(() => {
    setTimeZone(user.time_zone);
  }, [user.time_zone]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavingProfile(true);

    try {
      const updated = await updateMe(displayName.trim() || null, timeZone);
      onUserUpdated(updated);
      notify.success("Profile saved.");
    } catch (error) {
      notify.error(
        error instanceof Error ? error.message : "Could not save your profile.",
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAvatarChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) {
      return;
    }

    if (!AVATAR_TYPES.has(file.type)) {
      notify.error("Choose a PNG, JPEG, GIF, WebP, or AVIF image.");
      return;
    }

    if (file.size > MAX_AVATAR_BYTES) {
      notify.error("Avatar must be 10 MB or smaller.");
      return;
    }

    setSavingAvatar(true);
    try {
      const updated = await uploadAvatar(file);
      onUserUpdated(updated);
      notify.success("Avatar updated.");
    } catch (error) {
      notify.error(
        error instanceof Error ? error.message : "Could not upload your avatar.",
      );
    } finally {
      setSavingAvatar(false);
    }
  };

  const removeAvatar = async () => {
    setSavingAvatar(true);

    try {
      await deleteAvatar();
      onUserUpdated({ ...user, avatar_url: null });
      notify.success("Avatar removed.");
    } catch (error) {
      notify.error(
        error instanceof Error ? error.message : "Could not remove your avatar.",
      );
    } finally {
      setSavingAvatar(false);
    }
  };

  const savePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (newPassword !== confirmPassword) {
      notify.error("New passwords do not match.");
      return;
    }

    setSavingPassword(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      notify.success("Password changed. Other sessions were signed out.");
    } catch (error) {
      notify.error(
        error instanceof Error ? error.message : "Could not change your password.",
      );
    } finally {
      setSavingPassword(false);
    }
  };

  const requestNotifications = async () => {
    if (!("Notification" in window)) {
      return;
    }

    try {
      setPermission(await Notification.requestPermission());
    } catch {
      // The prompt may be blocked; the status stays as-is.
    }
  };

  const sendTestNotification = () => {
    if (permission !== "granted") {
      return;
    }

    new Notification("Calendar reminders are on", {
      body: "This is a test notification.",
    });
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
      <div
        className="modal settings-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
      >
        <div className="settings-head">
          <h2 className="modal-title" id="settings-modal-title">
            Profile
          </h2>
          <button
            type="button"
            className="icon-btn"
            aria-label="Close"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="settings-body">
          <div className="settings-panel">
              <form className="settings-panel" onSubmit={saveProfile}>
                <div className="field">
                  <span className="field-label">Avatar</span>
                  <div className="avatar-field">
                    <span className="avatar-preview" aria-hidden="true">
                      {avatarSrc ? <img src={avatarSrc} alt="" /> : avatarInitial}
                    </span>
                    <div className="avatar-controls">
                      <div className="settings-actions">
                        <label
                          className={`attach-button${
                            savingAvatar ? " is-busy" : ""
                          }`}
                        >
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/gif,image/webp,image/avif"
                            onChange={(event) => void handleAvatarChange(event)}
                            disabled={savingAvatar}
                          />
                          {savingAvatar
                            ? "Uploading…"
                            : user.avatar_url
                              ? "Replace photo"
                              : "Upload photo"}
                        </label>
                        {user.avatar_url && (
                          <button
                            type="button"
                            className="btn btn-ghost"
                            disabled={savingAvatar}
                            onClick={() => void removeAvatar()}
                          >
                            Remove
                          </button>
                        )}
                      </div>
                      <p className="field-hint">
                        PNG, JPEG, GIF, WebP, or AVIF, up to 10 MB.
                      </p>
                    </div>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="profile-name">Display name</label>
                <input
                  id="profile-name"
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  maxLength={120}
                  placeholder="Your name"
                />
              </div>
              <div className="field">
                <label htmlFor="profile-time-zone">Time zone</label>
                <TimeZonePicker
                  id="profile-time-zone"
                  value={timeZone}
                  onChange={setTimeZone}
                />
                <p className="field-hint">
                  Search a city or region. Event times, reminders, and today use
                  this zone.
                </p>
              </div>
              <div className="field">
                <label htmlFor="profile-email">Email</label>
                <input id="profile-email" value={user.email} readOnly />
              </div>
              <p className="field-hint">
                Member since {new Date(user.created_at).toLocaleDateString()}.
              </p>

              <div className="settings-block">
                <h3>Default view</h3>
                <div className="field">
                  <label htmlFor="default-view">Open calendar in</label>
                  <select
                    id="default-view"
                    value={defaultView}
                    onChange={(event) =>
                      onDefaultViewChange(event.target.value as CalendarView)
                    }
                  >
                    <option value="day">Day</option>
                    <option value="week">Week</option>
                    <option value="month">Month</option>
                  </select>
                </div>
              </div>

              <div className="settings-block">
                <h3>Browser reminders</h3>
                <p className="field-hint">
                  Reminders fire 30 minutes before an event while this app is open.
                </p>
                <p className="settings-status">
                  {permission === "granted" && "Browser notifications are enabled."}
                  {permission === "default" &&
                    "Browser notifications are not enabled yet."}
                  {permission === "denied" &&
                    "Notifications are blocked in your browser settings."}
                  {permission === "unsupported" &&
                    "This browser does not support notifications."}
                </p>
                <div className="settings-actions">
                  {permission === "default" && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void requestNotifications()}
                    >
                      Enable notifications
                    </button>
                  )}
                  {permission === "granted" && (
                    <button
                      type="button"
                      className="btn"
                      onClick={sendTestNotification}
                    >
                      Send test notification
                    </button>
                  )}
                </div>
              </div>

              <div className="settings-actions">
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={savingProfile}
                >
                  {savingProfile ? "Saving…" : "Save profile"}
                </button>
              </div>
              </form>

              <form className="settings-panel" onSubmit={savePassword}>
                <div className="settings-block">
                  <h3>Password</h3>
                  <div className="field">
                    <label htmlFor="current-password">Current password</label>
                    <input
                      id="current-password"
                      type="password"
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={(event) => setCurrentPassword(event.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="new-password">New password</label>
                    <input
                      id="new-password"
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      maxLength={120}
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      required
                    />
                    <p className="field-hint">8–120 characters.</p>
                  </div>
                  <div className="field">
                    <label htmlFor="confirm-password">Confirm new password</label>
                    <input
                      id="confirm-password"
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      maxLength={120}
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      required
                    />
                  </div>

                  <div className="settings-actions">
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={savingPassword}
                    >
                      {savingPassword ? "Changing…" : "Change password"}
                    </button>
                  </div>
                </div>
              </form>
            </div>
        </div>
      </div>
    </div>
  );
}
