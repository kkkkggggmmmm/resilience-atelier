import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerOfflineServiceWorker } from "./adapters/pwaAdapter.ts";
import { App } from "./App.tsx";
import { AppErrorBoundary } from "./shell/AppErrorBoundary.tsx";
import { announceUpdateReady } from "./shell/updateNotice.ts";
import "./styles/base.css";
import "./styles/clinician.css";
import "./styles/patient.css";

const container = document.getElementById("root");
if (container === null) {
  throw new Error("index.html に #root がありません。");
}
// アプリの外枠ごと失敗しても、真っ白にせず番号を出す（A-7）
createRoot(container).render(
  <StrictMode>
    <AppErrorBoundary
      onRetry={() => {
        window.location.reload();
      }}
    >
      <App />
    </AppErrorBoundary>
  </StrictMode>,
);

// 新しい版が届いたら、画面に知らせる（切り替えは、本人が「更新する」を押したとき・A-7）
const registerWorker = (): void => {
  void registerOfflineServiceWorker({ enabled: import.meta.env.PROD, onUpdateReady: announceUpdateReady });
};
if (document.readyState === "complete") {
  registerWorker();
} else {
  window.addEventListener("load", registerWorker, { once: true });
}
