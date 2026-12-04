// @vitest-environment jsdom
// Task 32 (TDD): pwaAdapter (SW registration & offline detection), platformRegistry (Web/Capacitor swap),
// capacitor.config.json integrity, and calm offline notice in App.tsx.
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import capacitorConfig from "../../capacitor.config.json";
import { App } from "../../src/App.tsx";
import { createCustomPlatformAdapters, createWebPlatformAdapters } from "../../src/adapters/platformRegistry.ts";
import { isOffline, registerOfflineServiceWorker, watchOnlineStatus } from "../../src/adapters/pwaAdapter.ts";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("pwaAdapter", () => {
  it("registers ./sw.js cleanly when supported, and never throws when unsupported or failing", async () => {
    const register = vi.fn(() => Promise.resolve({ scope: "/" }));
    const res = await registerOfflineServiceWorker({
      enabled: true,
      serviceWorker: { register },
    });
    expect(res).toEqual({ status: "registered", scope: "/" });
    expect(register).toHaveBeenCalledWith("./sw.js", { scope: "./" });

    expect(await registerOfflineServiceWorker({ enabled: false, serviceWorker: { register } })).toEqual({
      status: "skipped",
    });
    expect(await registerOfflineServiceWorker({ enabled: true, serviceWorker: undefined })).toEqual({
      status: "unsupported",
    });

    const failing = vi.fn(() => Promise.reject(new Error("blocked")));
    expect(await registerOfflineServiceWorker({ enabled: true, serviceWorker: { register: failing } })).toEqual({
      status: "failed",
    });
  });

  it("detects offline state and reacts to online/offline window events", () => {
    expect(isOffline({ onLine: false })).toBe(true);
    expect(isOffline({ onLine: true })).toBe(false);

    const events: boolean[] = [];
    const stop = watchOnlineStatus((offline) => {
      events.push(offline);
    });
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
    stop();
    window.dispatchEvent(new Event("offline"));
    expect(events).toEqual([true, false]);
  });
});

describe("platformRegistry & capacitor.config.json", () => {
  it("builds default web adapters and allows swapping individual adapters for Capacitor without touching UI", () => {
    const web = createWebPlatformAdapters();
    expect(web.runtime).toBe("web_pwa");
    expect(web.sync.mode).toBe("local_preview");

    const custom = createCustomPlatformAdapters({ runtime: "capacitor_native" });
    expect(custom.runtime).toBe("capacitor_native");
  });

  it("ships a valid capacitor.config.json pointing to webDir=dist with https Android scheme for Web Crypto API", () => {
    expect(capacitorConfig.webDir).toBe("dist");
    expect(capacitorConfig.server.androidScheme).toBe("https");
    expect(capacitorConfig.server.cleartext).toBe(false);
    expect(capacitorConfig.appName).toContain("レジリエンス");
  });
});

describe("App calm offline banner", () => {
  it("shows a calm non-intrusive offline notice when offline event fires and hides it back online", () => {
    render(<App />);
    expect(screen.queryByText(/オフラインで開いています/u)).toBeNull();
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByText(/オフラインで開いています/u)).toBeDefined();
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.queryByText(/オフラインで開いています/u)).toBeNull();
  });
});
