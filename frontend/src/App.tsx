import { useEffect, useState } from "react";

import AppShell from "./components/AppShell";
import LoginPage from "./components/LoginPage";
import { getMe, logout } from "./lib/api";
import type { User } from "./types";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    getMe()
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setChecking(false));
  }, []);

  async function handleLogout() {
    try {
      await logout();
    } catch {
      // Clear the local session even if the server is unreachable.
    } finally {
      setUser(null);
    }
  }

  if (checking) {
    return (
      <div className="boot-screen" role="status">
        <span className="spinner" aria-hidden="true" />
        <p>Checking your session…</p>
      </div>
    );
  }

  if (!user) {
    return <LoginPage onLoggedIn={(nextUser) => setUser(nextUser)} />;
  }

  return <AppShell user={user} onLogout={() => void handleLogout()} onUserUpdated={setUser} />;
}
