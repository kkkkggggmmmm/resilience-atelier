// @vitest-environment jsdom
// C-4: 棚の「暗号化した同期（試作）」と「暗号化バックアップ」で、新しく決める合言葉の決まりと言葉をそろえる。
// 直す前は、同期の欄が「8 文字以上」で、数字 8 桁（12345678）でも同期が始まっていた。
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createIndexedDbStorage } from "../../src/adapters/storageAdapter.ts";
import { createMemorySyncTransport } from "../../src/adapters/syncAdapter.ts";
import { PatientWorkspace } from "../../src/patient/PatientWorkspace.tsx";
import { PASSPHRASE_RULE_MESSAGE } from "../../src/patient/shelf/passphraseCopy.ts";

afterEach(() => {
  cleanup();
});

const openShelf = () => {
  const storage = createIndexedDbStorage({ namespace: "passphrase-rule", indexedDB: new IDBFactory() });
  render(
    <PatientWorkspace
      headingRef={{ current: null }}
      onOpenSupport={vi.fn()}
      storage={storage}
      syncTransport={createMemorySyncTransport()}
      now={() => 10_000}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /3\. アトリエの棚/u }));
  return storage;
};

describe("C-4 one passphrase rule on the shelf", () => {
  it("names the same length on the sync field and the backup field", () => {
    const storage = openShelf();
    const sync = screen.getByRole("region", { name: /暗号化した同期（試作）/u });
    expect(within(sync).getByLabelText("合言葉（15 文字以上）")).toBeDefined();
    expect(screen.getByLabelText("バックアップ用の合言葉（15 文字以上）")).toBeDefined();
    expect(document.body.textContent).not.toContain("8 文字以上");
    storage.close();
  });

  it("refuses 12345678 for sync, says the rule in plain words, and shows no recovery key", async () => {
    const storage = openShelf();
    const sync = screen.getByRole("region", { name: /暗号化した同期（試作）/u });
    fireEvent.change(within(sync).getByLabelText(/^ニックネーム（/u), { target: { value: "tester-01" } });
    fireEvent.change(within(sync).getByLabelText("合言葉（15 文字以上）"), { target: { value: "12345678" } });
    fireEvent.click(within(sync).getByRole("button", { name: /暗号化して同期を始める/u }));
    await waitFor(() => {
      expect(within(sync).getByText(PASSPHRASE_RULE_MESSAGE)).toBeDefined();
    });
    expect(within(sync).queryByTestId("one-time-recovery-key")).toBeNull();
    storage.close();
  });

  // 断りの文は、押したボタンのすぐ下に出す。直す前は、折りたたみ 2 つを挟んだ欄のいちばん下に出て、スマホでは画面の外になりやすかった
  it("shows the sync refusal right under the button that was pressed, once", async () => {
    const storage = openShelf();
    const sync = screen.getByRole("region", { name: /暗号化した同期（試作）/u });
    const passField = within(sync).getByLabelText("合言葉（15 文字以上）");
    fireEvent.change(within(sync).getByLabelText(/^ニックネーム（/u), { target: { value: "tester-01" } });
    fireEvent.change(passField, { target: { value: "12345678" } });
    const button = within(sync).getByRole("button", { name: /暗号化して同期を始める/u });
    fireEvent.click(button);
    const alert = await within(sync).findByRole("alert");
    expect(alert.textContent).toBe(PASSPHRASE_RULE_MESSAGE);
    expect(within(sync).getAllByText(PASSPHRASE_RULE_MESSAGE)).toHaveLength(1);
    expect(button.nextElementSibling).toBe(alert);
    expect(passField.closest("form")?.contains(alert)).toBe(true);
    storage.close();
  });

  it("refuses 12345678 for the backup and shows the refusal right under its button, with no recovery key", async () => {
    const storage = openShelf();
    fireEvent.change(screen.getByLabelText("バックアップ用の合言葉（15 文字以上）"), { target: { value: "12345678" } });
    const button = screen.getByRole("button", { name: /暗号化バックアップを作成する/u });
    fireEvent.click(button);
    await waitFor(() => {
      expect(screen.getByText(PASSPHRASE_RULE_MESSAGE)).toBeDefined();
    });
    expect(screen.getAllByText(PASSPHRASE_RULE_MESSAGE)).toHaveLength(1);
    expect(button.nextElementSibling).toBe(screen.getByText(PASSPHRASE_RULE_MESSAGE));
    expect(screen.queryByText(/バックアップ用リカバリキー（一度だけ表示）/u)).toBeNull();
    storage.close();
  });
});
