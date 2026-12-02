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
  // shortcut: paws can overlap; use collision-aware placement if that becomes noticeable.
  const [paws] = useState(() =>
    Array.from({ length: 14 }, () => ({
      top: `${Math.random() * 80 + 10}%`,
      left: `${Math.random() * 80 + 10}%`,
      rotation: Math.random() * 360,
    })),
  );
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
      <div className="login-intro" aria-hidden="true">
        <div className="login-intro-paw">
          <span className="login-intro-toe login-intro-toe--left-outer" />
          <span className="login-intro-toe login-intro-toe--left-inner" />
          <span className="login-intro-toe login-intro-toe--right-inner" />
          <span className="login-intro-toe login-intro-toe--right-outer" />
          <span className="login-intro-pad" />
          <img className="login-intro-mascot" src="/images/smallcat-mascot.png" alt="" />
        </div>
        <img
          className="login-intro-logo"
          src="/images/smallcat-calendar-logo.png"
          alt=""
        />
      </div>
      <div className="login-paw-trail" aria-hidden="true">
        {paws.map((paw, index) => (
          <span
            key={index}
            className="paw-print"
            style={{
              top: paw.top,
              left: paw.left,
              transform: `rotate(${paw.rotation}deg)`,
            }}
          />
        ))}
      </div>
      <section className="login-card" aria-labelledby="login-title">
        <div className="login-brand">
          <img
            className="login-brand-logo"
            src="/images/smallcat-calendar-logo.png"
            alt="Smallcat Calendar"
          />
          <img className="login-mascot" src="/images/smallcat-mascot.png" alt="" />
        </div>

        <div key={mode} className="login-mode-content">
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
        </div>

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
