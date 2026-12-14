// @vitest-environment jsdom
// B-13：支援先のいちばん上（119・110 の欄のすぐ下）に「自分の連絡先」。
// 主治医・家族・地域の窓口など 1〜3 件を、この端末の中だけに控え、1 回押すだけで電話できる（tel: リンクなのでオフラインでも）。
// 医療者版から開いた支援先には出さない。記録の書き出しには入らず、「端末の記録をすべて消す」では一緒に消える。
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createIndexedDbStorage, type StorageAdapter } from "../../src/adapters/storageAdapter.ts";
import { createMemorySyncTransport } from "../../src/adapters/syncAdapter.ts";
import { App } from "../../src/App.tsx";
import { MY_CONTACTS_NOT_SAVED, MyContactsCard } from "../../src/patient/contacts/MyContactsCard.tsx";
import {
  addMyContact,
  checkMyContactInput,
  loadMyContacts,
  MY_CONTACTS_STORAGE_KEY,
  parseStoredMyContacts,
  removeMyContact,
  restoreMyContact,
  saveMyContacts,
  updateMyContact,
  type MyContact,
} from "../../src/patient/contacts/myContacts.ts";
import { PatientWorkspace } from "../../src/patient/PatientWorkspace.tsx";
import { PATIENT_STORAGE_NAMESPACE } from "../../src/patient/store/patientStore.ts";
import { SupportScreen } from "../../src/shell/SupportScreen.tsx";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

const doctor: MyContact = { id: "c1", who: "主治医（テストクリニック）", tel: "03-1234-5678", note: "平日 9〜17 時" };
const family: MyContact = { id: "c2", who: "家族", tel: "090-0000-1111", note: "" };
const office: MyContact = { id: "c3", who: "市の保健センター", tel: "0120-000-222", note: "" };

const patientStorage = (idb: IDBFactory): StorageAdapter => createIndexedDbStorage({ namespace: PATIENT_STORAGE_NAMESPACE, indexedDB: idb });

function renderSupport(storage: StorageAdapter) {
  return render(<SupportScreen headingRef={{ current: null }} onBack={vi.fn()} personalContacts={<MyContactsCard storage={storage} />} />);
}

const contactsRegion = (): HTMLElement => screen.getByRole("region", { name: "自分の連絡先" });

async function addContact(who: string, tel: string, note = ""): Promise<void> {
  const region = contactsRegion();
  fireEvent.click(await within(region).findByRole("button", { name: /控える/u }));
  fireEvent.change(within(region).getByLabelText("だれ・どこ"), { target: { value: who } });
  fireEvent.change(within(region).getByLabelText("電話番号"), { target: { value: tel } });
  fireEvent.change(within(region).getByLabelText(/メモ/u), { target: { value: note } });
  fireEvent.click(within(region).getByRole("button", { name: "控える" }));
}

describe("B-13 自分の連絡先: checking and keeping (myContacts.ts)", () => {
  it("asks for both who and the number, and accepts full-width digits, hyphens and brackets", () => {
    const empty = checkMyContactInput({ who: " ", tel: "", note: "" });
    expect(empty.ok ? [] : empty.error).toEqual(["who_missing", "tel_missing"]);

    const fullWidth = checkMyContactInput({ who: " 主治医 ", tel: "０３－１２３４－５６７８", note: " 平日のみ " });
    expect(fullWidth.ok && fullWidth.value).toEqual({ who: "主治医", tel: "03-1234-5678", note: "平日のみ" });
    expect(checkMyContactInput({ who: "母", tel: "03(1234)5678", note: "" }).ok).toBe(true);
    // 名前とメモは書いたまま（全角のかっこを半角に変えない）。そろえるのは番号だけ
    const asWritten = checkMyContactInput({ who: "主治医（テストクリニック）", tel: "03-1234-5678", note: "受付（平日）" });
    expect(asWritten.ok && [asWritten.value.who, asWritten.value.note]).toEqual(["主治医（テストクリニック）", "受付（平日）"]);
  });

  it("refuses what cannot be called: letters, too few or too many digits, and # short codes", () => {
    for (const tel of ["でんわ", "12", "1234567890123456", "#7119", "03-1234-5678 内線 12"]) {
      const res = checkMyContactInput({ who: "だれか", tel, note: "" });
      expect(res.ok ? [] : res.error, tel).toEqual(["tel_invalid"]);
    }
  });

  it("keeps at most 3, edits in place, and puts a removed one back where it was", () => {
    const three = [doctor, family, office];
    const fourth = addMyContact(three, { who: "友人", tel: "080-0000-3333", note: "" }, "c4");
    expect(fourth.ok ? "added" : fourth.error).toBe("limit_reached");

    const edited = updateMyContact(three, "c2", { who: "姉", tel: "090-0000-9999", note: "夜は留守番電話" });
    expect(edited.ok && edited.value.map((c) => c.who)).toEqual(["主治医（テストクリニック）", "姉", "市の保健センター"]);

    const removed = removeMyContact(three, "c2");
    expect(removed?.next.map((c) => c.id)).toEqual(["c1", "c3"]);
    expect(removed?.index).toBe(1);
    const restored = removed === undefined ? undefined : restoreMyContact(removed.next, removed.removed, removed.index);
    expect(restored?.ok && restored.value.map((c) => c.id)).toEqual(["c1", "c2", "c3"]);
    const full = restoreMyContact(three, family, 0);
    expect(full.ok ? "restored" : full.error).toBe("limit_reached");
  });

  it("reads back only well-formed, callable entries (at most 3), and nothing from another shape", () => {
    expect(parseStoredMyContacts(undefined)).toEqual([]);
    expect(parseStoredMyContacts({ version: 2, contacts: [doctor] })).toEqual([]);
    const parsed = parseStoredMyContacts({
      version: 1,
      contacts: [doctor, { ...family, tel: "でんわ" }, { id: "c9", who: "", tel: "03-0000-0000", note: "" }, doctor, family, office, { ...office, id: "c5" }],
    });
    // 番号の読めない c2・空の c9・2 度目の c1 は使わず、そのあとの c2・c3 で 3 件になったところで止まる（c5 は入らない）
    expect(parsed.map((c) => c.id)).toEqual(["c1", "c2", "c3"]);
  });

  it("saves on this device and removes the key when the last one goes (no empty box left behind)", async () => {
    const storage = patientStorage(new IDBFactory());
    expect((await saveMyContacts(storage, [doctor])).ok).toBe(true);
    const loaded = await loadMyContacts(storage);
    expect(loaded.ok && loaded.value).toEqual([doctor]);
    expect((await saveMyContacts(storage, [])).ok).toBe(true);
    const keys = await storage.keys();
    expect(keys.ok && keys.value).not.toContain(MY_CONTACTS_STORAGE_KEY);
  });
});

describe("B-13 自分の連絡先 on 支援先", () => {
  it("sits right below 119/110 and above the other places to ask", async () => {
    renderSupport(patientStorage(new IDBFactory()));
    const emergency = screen.getByRole("region", { name: "いますぐ危ないとき" });
    const mine = contactsRegion();
    const index = screen.getByRole("navigation", { name: "ほかの相談先" });
    expect(emergency.compareDocumentPosition(mine) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mine.compareDocumentPosition(index) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mine.textContent).toContain("3 件まで控えておけます");
    expect(mine.textContent).toContain("この端末の中だけに保存します");
    expect(await within(mine).findByRole("button", { name: "連絡先を控える" })).toBeDefined();
  });

  it("says what is missing, focuses the first empty field, then keeps a contact that is one tap from a call", async () => {
    const idb = new IDBFactory();
    const view = renderSupport(patientStorage(idb));
    const region = contactsRegion();
    fireEvent.click(await within(region).findByRole("button", { name: "連絡先を控える" }));
    const whoInput = within(region).getByLabelText("だれ・どこ");
    expect(document.activeElement).toBe(whoInput);

    fireEvent.click(within(region).getByRole("button", { name: "控える" }));
    expect(within(region).getByRole("alert").textContent).toBe("「だれ・どこ」と「電話番号」が、まだ空です。両方を書くと控えられます。");
    expect(whoInput.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(whoInput);

    fireEvent.change(whoInput, { target: { value: "主治医（テストクリニック）" } });
    fireEvent.change(within(region).getByLabelText("電話番号"), { target: { value: "でんわ" } });
    fireEvent.click(within(region).getByRole("button", { name: "控える" }));
    expect(within(region).getByRole("alert").textContent).toContain("数字 3〜15 桁");
    expect(document.activeElement).toBe(within(region).getByLabelText("電話番号"));

    fireEvent.change(within(region).getByLabelText("電話番号"), { target: { value: "０３－１２３４－５６７８" } });
    fireEvent.change(within(region).getByLabelText(/メモ/u), { target: { value: "平日 9〜17 時" } });
    fireEvent.click(within(region).getByRole("button", { name: "控える" }));

    const call = within(region).getByRole("link", { name: "03-1234-5678 に電話する（主治医（テストクリニック））" });
    expect(call.getAttribute("href")).toBe("tel:0312345678");
    expect(within(region).getByText("平日 9〜17 時")).toBeDefined();
    // 「控えました」は、書き込みが終わってから出る
    await waitFor(() => {
      expect(within(region).getByRole("status").textContent).toBe("「主治医（テストクリニック）」を控えました。番号を押すと、この画面から電話できます。");
    });
    expect(document.activeElement).toBe(within(region).getByRole("heading", { name: "自分の連絡先" }));

    // ページを閉じて開き直しても、この端末に残っている
    const check = patientStorage(idb);
    await waitFor(async () => {
      const stored = await loadMyContacts(check);
      expect(stored.ok && stored.value.map((c) => c.tel)).toEqual(["03-1234-5678"]);
    });
    view.unmount();
    renderSupport(patientStorage(idb));
    expect(await within(contactsRegion()).findByRole("link", { name: /^03-1234-5678 に電話する/u })).toBeDefined();
  });

  it("stops at 3 and says how to swap one, edits one in place, and can undo a removal", async () => {
    const storage = patientStorage(new IDBFactory());
    await saveMyContacts(storage, [doctor, family]);
    renderSupport(storage);
    const region = contactsRegion();
    expect(await within(region).findByRole("button", { name: "もう 1 件控える（あと 1 件）" })).toBeDefined();
    await addContact("市の保健センター", "0120-000-222");
    expect(within(region).getAllByRole("link", { name: /に電話する/u })).toHaveLength(3);
    expect(within(region).queryByRole("button", { name: /控える/u })).toBeNull();
    expect(region.textContent).toContain("3 件まで控えられます。入れかえるときは、どれかを直すか消してください。");

    // 直す：その場で書きかえ、並びはそのまま
    fireEvent.click(within(region).getByRole("button", { name: "「家族」の控えを直す" }));
    expect(within(region).getByLabelText<HTMLInputElement>("だれ・どこ").value).toBe("家族");
    fireEvent.change(within(region).getByLabelText("だれ・どこ"), { target: { value: "姉" } });
    fireEvent.click(within(region).getByRole("button", { name: "直した内容で控える" }));
    expect(within(region).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "主治医（テストクリニック）",
      "姉",
      "市の保健センター",
    ]);

    // 消す → 元に戻す（同じ位置へ）
    fireEvent.click(within(region).getByRole("button", { name: "「姉」の控えを消す" }));
    expect(within(region).queryByText("姉")).toBeNull();
    // 「消しました（元に戻す）」は書き込みが終わってから出て、フォーカスもそこへ移る
    const undo = await within(region).findByRole("button", { name: "元に戻す" });
    await waitFor(() => {
      expect(document.activeElement).toBe(undo);
    });
    expect(within(region).getByRole("status").textContent).toContain("「姉」の控えを消しました。");
    fireEvent.click(undo);
    expect(within(region).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "主治医（テストクリニック）",
      "姉",
      "市の保健センター",
    ]);
    await waitFor(() => {
      expect(within(region).getByRole("status").textContent).toBe("「姉」の控えを戻しました。");
    });
  });

  it("returns focus to the button that opened the form when the form is closed without saving", async () => {
    const storage = patientStorage(new IDBFactory());
    await saveMyContacts(storage, [doctor]);
    renderSupport(storage);
    const region = contactsRegion();
    fireEvent.click(await within(region).findByRole("button", { name: "「主治医（テストクリニック）」の控えを直す" }));
    fireEvent.click(within(region).getByRole("button", { name: "やめる" }));
    expect(document.activeElement).toBe(within(region).getByRole("button", { name: "「主治医（テストクリニック）」の控えを直す" }));
    fireEvent.click(within(region).getByRole("button", { name: "もう 1 件控える（あと 2 件）" }));
    fireEvent.click(within(region).getByRole("button", { name: "やめる" }));
    expect(document.activeElement).toBe(within(region).getByRole("button", { name: "もう 1 件控える（あと 2 件）" }));
  });

  it("still lets the number be tapped where this device cannot keep it, and says so instead of failing silently", async () => {
    renderSupport(createIndexedDbStorage({ namespace: PATIENT_STORAGE_NAMESPACE, indexedDB: null }));
    const region = contactsRegion();
    await waitFor(() => {
      expect(region.textContent).toContain(MY_CONTACTS_NOT_SAVED);
    });
    await addContact("家族", "090-0000-1111");
    expect(within(region).getByRole("link", { name: /^090-0000-1111 に電話する/u }).getAttribute("href")).toBe("tel:09000001111");
    expect(within(region).getByRole("status").textContent).toContain("この端末には保存できませんでした");
  });
});

describe("B-13 自分の連絡先 stays on the patient side and on this device", () => {
  it("shows on 支援先 opened from the patient side, and not on 支援先 opened from the clinician side", () => {
    render(<App />);
    fireEvent.click(screen.getAllByRole("button", { name: "支援先" })[0] as HTMLElement);
    expect(screen.getByRole("region", { name: "自分の連絡先" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "医療者・支援者向け" }));
    fireEvent.click(screen.getAllByRole("button", { name: "支援先" })[0] as HTMLElement);
    expect(screen.getByRole("heading", { level: 1, name: "支援先" })).toBeDefined();
    expect(screen.queryByRole("region", { name: "自分の連絡先" })).toBeNull();
    expect(document.body.textContent).not.toContain("自分の連絡先");
  });

  it("keeps the shared 支援先 screen free of patient code (the contacts come in from App only on the patient side)", () => {
    const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../src/shell/SupportScreen.tsx"), "utf8");
    expect(source).not.toMatch(/from "\.\.\/patient\//u);
  });

  it("uses the very storage area of the patient records by default, so 「端末の記録をすべて消す」 on the shelf reaches it", async () => {
    // 部品どうしに保存先を渡さず、それぞれの既定の保存先（この端末の IndexedDB）を使ったときに、同じ領域になっていること
    vi.stubGlobal("indexedDB", new IDBFactory());
    try {
      const support = render(<SupportScreen headingRef={{ current: null }} onBack={vi.fn()} personalContacts={<MyContactsCard />} />);
      await addContact("家族", "090-0000-1111");
      const check = createIndexedDbStorage({ namespace: PATIENT_STORAGE_NAMESPACE });
      await waitFor(async () => {
        const stored = await loadMyContacts(check);
        expect(stored.ok && stored.value.map((c) => c.who)).toEqual(["家族"]);
      });
      support.unmount();

      const workspace = render(
        <PatientWorkspace headingRef={{ current: null }} onOpenSupport={vi.fn()} syncTransport={createMemorySyncTransport()} now={() => 60_000} />,
      );
      fireEvent.click(screen.getByRole("button", { name: /3\. アトリエの棚/u }));
      fireEvent.click(screen.getByRole("button", { name: "端末の記録をすべて消す" }));
      fireEvent.click(screen.getByRole("button", { name: "本当に端末の記録をすべて消す" }));
      await waitFor(() => {
        expect(screen.getByText(/この端末の記録を消しました/u)).toBeDefined();
      });
      workspace.unmount();

      render(<SupportScreen headingRef={{ current: null }} onBack={vi.fn()} personalContacts={<MyContactsCard />} />);
      expect(await within(contactsRegion()).findByRole("button", { name: "連絡先を控える" })).toBeDefined();
      expect(within(contactsRegion()).queryByRole("link")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("is not in the records export, and goes with 「端末の記録をすべて消す」, which says so before erasing", async () => {
    const idb = new IDBFactory();
    await saveMyContacts(patientStorage(idb), [doctor]);
    render(
      <PatientWorkspace
        headingRef={{ current: null }}
        onOpenSupport={vi.fn()}
        storage={patientStorage(idb)}
        syncTransport={createMemorySyncTransport()}
        now={() => 50_000}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /3\. アトリエの棚/u }));
    fireEvent.click(screen.getByRole("button", { name: "端末の記録を書き出す" }));
    const exported = screen.getByLabelText<HTMLTextAreaElement>(/書き出した記録/u).value;
    expect(exported).not.toContain("テストクリニック");
    expect(exported).not.toContain("03-1234-5678");
    expect(exported).not.toContain("0312345678");

    fireEvent.click(screen.getByRole("button", { name: "端末の記録をすべて消す" }));
    expect(screen.getByText(/支援先に控えた自分の連絡先/u)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "本当に端末の記録をすべて消す" }));
    await waitFor(() => {
      expect(screen.getByText(/この端末の記録を消しました/u)).toBeDefined();
    });
    const after = await loadMyContacts(patientStorage(idb));
    expect(after.ok && after.value).toEqual([]);
  });
});
