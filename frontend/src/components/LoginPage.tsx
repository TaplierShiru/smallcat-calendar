import { useState, type FormEvent } from "react";

import { login, register } from "../lib/api";
import { notify } from "../lib/notifications";
import type { User } from "../types";

interface LoginPageProps {
  onLoggedIn: (user: User) => void;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_PATTERN = /^[A-Za-z0-9_.-]{3,30}$/;

export default function LoginPage({ onLoggedIn }: LoginPageProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [loginName, setLoginName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting) {
      return;
    }

    const trimmedLogin = loginName.trim();

    if (mode === "register") {
      const trimmedUsername = username.trim();
      const trimmedEmail = email.trim();

      if (!USERNAME_PATTERN.test(trimmedUsername)) {
        notify.error(
          "Login must be 3-30 characters: letters, digits, dots, hyphens or underscores.",
        );
        return;
      }

      if (!EMAIL_PATTERN.test(trimmedEmail)) {
        notify.error("Enter a valid email address, for example name@example.com.");
        return;
      }

      if (password.length < 8) {
        notify.error("Password must be at least 8 characters.");
        return;
      }

      if (password !== confirmPassword) {
        notify.error("Passwords do not match.");
        return;
      }

      setSubmitting(true);
      try {
        const user = await register({
          username: trimmedUsername.toLowerCase(),
          email: trimmedEmail,
          password,
        });
        onLoggedIn(user);
      } catch (err) {
        notify.error(
          err instanceof Error ? err.message : "Something went wrong. Please try again.",
        );
      } finally {
        setSubmitting(false);
      }

      return;
    }

    if (!trimmedLogin) {
      notify.error("Enter your email or login.");
      return;
    }

    if (!password) {
      notify.error("Enter your password.");
      return;
    }

    setSubmitting(true);
    try {
      const user = await login({ login: trimmedLogin, password });
      onLoggedIn(user);
    } catch (err) {
      notify.error(
        err instanceof Error ? err.message : "Something went wrong. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="login-title">
        <div className="login-brand">
          <span className="brand-icon" aria-hidden="true">
            <CalendarIcon />
          </span>
          <span className="login-brand-name">Calendar</span>
        </div>

        <h1 id="login-title" className="login-title">
          {mode === "login" ? "Welcome back" : "Create your account"}
        </h1>
        <p className="login-subtitle">
          {mode === "login"
            ? "Log in to open your calendar."
            : "A default calendar is created for you right after sign-up."}
        </p>

        <form className="login-form" onSubmit={handleSubmit} noValidate>
          {mode === "register" && (
            <>
              <div className="field">
                <label htmlFor="login-username">Login</label>
                <input
                  id="login-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="login-email">Email</label>
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </div>
            </>
          )}

          {mode === "login" && (
            <div className="field">
              <label htmlFor="login-identifier">Email or login</label>
              <input
                id="login-identifier"
                name="login"
                type="text"
                autoComplete="username"
                value={loginName}
                onChange={(event) => setLoginName(event.target.value)}
                required
              />
            </div>
          )}

          <div className="field">
            <label htmlFor="login-password">Password</label>
            <input
              id="login-password"
              name="password"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </div>

          {mode === "register" && (
            <div className="field">
              <label htmlFor="login-confirm-password">Confirm password</label>
              <input
                id="login-confirm-password"
                name="confirm-password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                required
              />
            </div>
          )}

          <button className="btn btn-primary login-submit" type="submit" disabled={submitting}>
            {submitting
              ? mode === "login"
                ? "Logging in…"
                : "Creating account…"
              : mode === "login"
                ? "Log in"
                : "Sign up"}
          </button>
        </form>

        <button
          type="button"
          className="login-switch"
          onClick={() => setMode(mode === "login" ? "register" : "login")}
        >
          {mode === "login"
            ? "No account yet? Create one"
            : "Already have an account? Log in"}
        </button>
      </section>
    </main>
  );
}

function CalendarIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="19"
      height="19"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="4.5" width="18" height="16" rx="3" />
      <path d="M3 9.5h18M8 2.5v4M16 2.5v4" />
    </svg>
  );
}
