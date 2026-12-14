// @vitest-environment jsdom
// A-7: 部品の読み込みに失敗しても、壊れたアドレスを開いても、画面を真っ白にせず、支援先の番号を残す。
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { AppErrorBoundary } from "../src/shell/AppErrorBoundary.tsx";
import { parseRouteHash } from "../src/shell/navigation.ts";

// 医療者版の部品の読み込みを失敗させる（通信が切れた瞬間・新しい版に切り替わった直後の再現）
vi.mock("../src/clinician/views/ClinicianWorkspace.tsx", () => {
  throw new Error("Failed to fetch dynamically imported module");
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "#pocket");
  vi.restoreAllMocks();
});

const header = (): HTMLElement => screen.getByRole("banner");

function expectSupportNumbers(): void {
  for (const number of ["119", "110"]) {
    const link = screen.getByRole("link", { name: new RegExp(`^${number} に電話する`, "u") });
    expect(link.getAttribute("href")).toBe(`tel:${number}`);
  }
  expect(screen.getByRole("link", { name: /^0120-279-338 に電話する/u }).getAttribute("href")).toBe("tel:0120279338");
}

function Broken(): never {
  throw new Error("描画の途中で壊れた");
}

describe("load failures never leave a blank screen (A-7)", () => {
  it("keeps the header 支援先 and shows the numbers when the clinician part cannot be loaded", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<App />);
    fireEvent.click(within(header()).getByRole("button", { name: "医療者・支援者向け" }));

    const heading = await screen.findByRole("heading", { level: 1, name: "画面を読み込めませんでした" });
    expect(document.activeElement).toBe(heading);
    expectSupportNumbers();
    expect(screen.getByRole("button", { name: "もう一度読み込む" })).toBeDefined();
    expect(within(header()).getByRole("button", { name: "支援先" })).toBeDefined();

    // 受け皿から支援先の画面へ移れる
    fireEvent.click(screen.getByRole("button", { name: "支援先を開く" }));
    expect(await screen.findByRole("heading", { level: 1, name: "支援先" })).toBeDefined();

    // 当事者向けへ戻れば、ふつうに開く
    fireEvent.click(within(header()).getByRole("button", { name: "当事者向け" }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("当事者向け");
  });

  it("opens the studio list for a broken address such as #studio/% instead of throwing", () => {
    expect(parseRouteHash("#studio/%")).toEqual({ view: "patient", page: "home", space: "studio" });
    expect(parseRouteHash("#studio/%E3%81")).toEqual({ view: "patient", page: "home", space: "studio" });

    window.history.replaceState(null, "", "#studio/%");
    render(<App />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("当事者向け");
    expect(screen.getByRole("group", { name: /5 つの棚で絞り込み/u })).toBeDefined();
    expect(within(header()).getByRole("button", { name: "支援先" })).toBeDefined();
    expect(screen.queryByText("画面を読み込めませんでした")).toBeNull();
  });

  it("still shows the numbers when the whole app fails, without a support button that could not open", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const onRetry = vi.fn();
    render(
      <AppErrorBoundary onRetry={onRetry}>
        <Broken />
      </AppErrorBoundary>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "画面を読み込めませんでした" })).toBeDefined();
    expectSupportNumbers();
    expect(screen.queryByRole("button", { name: "支援先を開く" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
