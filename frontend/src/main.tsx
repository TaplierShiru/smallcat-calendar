import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import { NotificationStack } from "./components/NotificationStack";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
    <NotificationStack />
  </StrictMode>,
);
