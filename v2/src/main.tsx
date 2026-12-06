import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerOfflineServiceWorker } from "./adapters/pwaAdapter.ts";
import { App } from "./App.tsx";
import "./styles/base.css";
import "./styles/clinician.css";
import "./styles/patient.css";

const container = document.getElementById("root");
if (container === null) {
  throw new Error("index.html に #root がありません。");
}
createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if (document.readyState === "complete") {
  void registerOfflineServiceWorker({ enabled: import.meta.env.PROD });
} else {
  window.addEventListener(
    "load",
    () => {
      void registerOfflineServiceWorker({ enabled: import.meta.env.PROD });
    },
    { once: true },
  );
}
