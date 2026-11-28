export type NotificationKind = "success" | "error";

export interface AppNotification {
  id: number;
  kind: NotificationKind;
  message: string;
}

type Listener = (items: AppNotification[]) => void;

let items: AppNotification[] = [];
let nextId = 1;
const listeners = new Set<Listener>();

function emit() {
  for (const listener of listeners) {
    listener(items);
  }
}

export function dismissNotification(id: number) {
  items = items.filter((item) => item.id !== id);
  emit();
}

export function clearNotifications() {
  items = [];
  emit();
}

function push(kind: NotificationKind, message: string) {
  const id = nextId;
  nextId += 1;
  items = [...items.slice(-3), { id, kind, message }];
  emit();
}

export const notify = {
  success: (message: string) => push("success", message),
  error: (message: string) => push("error", message),
};

export function subscribeNotifications(listener: Listener) {
  listeners.add(listener);
  listener(items);

  return () => {
    listeners.delete(listener);
  };
}
