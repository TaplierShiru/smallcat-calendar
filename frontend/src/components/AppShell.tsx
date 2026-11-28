import CalendarPage from "./CalendarPage";
import type { User } from "../types";

interface AppShellProps {
  user: User;
  onLogout: () => void;
  onUserUpdated: (user: User) => void;
}

export default function AppShell({
  user,
  onLogout,
  onUserUpdated,
}: AppShellProps) {
  return (
    <div className="app-shell">
      <main className="page-content">
        <CalendarPage
          user={user}
          onLogout={onLogout}
          onUserUpdated={onUserUpdated}
        />
      </main>
    </div>
  );
}
