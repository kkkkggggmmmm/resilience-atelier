// @vitest-environment jsdom
// A-7: 新しい版が待っているときは、開いているタブに知らせ、本人が「更新する」を押したときだけ切り替える。
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { announceUpdateReady, subscribeUpdateReady } from "../src/shell/updateNotice.ts";

afterEach(() => {
  cleanup();
});

describe("new version notice (A-7)", () => {
  it("shows nothing until a new version waits, then switches only when 更新する is pressed", () => {
    render(<App />);
    expect(screen.queryByText(/新しい版があります/u)).toBeNull();

    const applyUpdate = vi.fn();
    act(() => {
      announceUpdateReady(applyUpdate);
    });
    const notice = screen.getByText(/新しい版があります/u);
    expect(notice.textContent).toContain("この端末の記録は、そのまま残ります");
    expect(applyUpdate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "更新する" }));
    expect(applyUpdate).toHaveBeenCalledTimes(1);
  });

  it("hands a notice that arrived before the screen to the screen that subscribes later", () => {
    const applyUpdate = vi.fn();
    announceUpdateReady(applyUpdate);
    const received = vi.fn();
    const stop = subscribeUpdateReady(received);
    expect(received).toHaveBeenCalledWith(applyUpdate);
    stop();
  });
});
