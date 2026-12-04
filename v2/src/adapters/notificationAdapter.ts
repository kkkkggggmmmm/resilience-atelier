/**
 * 習慣のきっかけ通知（spec/SPEC-patient-skill-studio.md 統合要素 C）。
 * 初期設定は完全オフ。本人が時刻と責めない文面を自分で選んで明示的にオンにしたときだけ、1 件の予定を作る。
 * 追いかけ通知・連続日数の催促はしない。1 回の操作でオフにでき、予定も取り消す。
 *
 * 予定を実際に作るのは各環境の NotificationPlatform（Capacitor のローカル通知など）。
 * Web 版（Phase 1）には確実に予定を作るしくみがないため、既定は「非対応」で、オンにはならない。
 */
import { err, ok, type Result } from "../shared/result.ts";
import { countCharacters } from "../shared/text.ts";

export interface ReminderChoice {
  /** "HH:MM"（24 時間表記） */
  readonly time: string;
  /** 本人が選んだ、責めない短い一文 */
  readonly message: string;
}

export interface NotificationSettings {
  readonly enabled: boolean;
  readonly reminder?: ReminderChoice;
}

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = Object.freeze({ enabled: false });

export type NotificationFailure =
  /** この環境では通知の予定を作れない */
  | "unsupported"
  /** 通知の許可が得られなかった */
  | "permission_denied"
  | "invalid_time"
  | "invalid_message";

export interface NotificationPlatform {
  readonly supported: boolean;
  readonly requestPermission: () => Promise<"granted" | "denied" | "default">;
  /** 毎日の通知を 1 件だけ予定する（前の予定は置き換える）。 */
  readonly scheduleDaily: (reminder: ReminderChoice) => Promise<void>;
  readonly cancelAll: () => Promise<void>;
}

/** 予定を作れない環境（Phase 1 の Web 版の既定）。 */
export const UNSUPPORTED_NOTIFICATION_PLATFORM: NotificationPlatform = Object.freeze({
  supported: false,
  requestPermission: () => Promise.resolve("denied" as const),
  scheduleDaily: () => Promise.resolve(),
  cancelAll: () => Promise.resolve(),
});

export interface NotificationAdapter {
  readonly settings: () => NotificationSettings;
  /** 本人の明示的な操作でだけ呼ぶ。許可を求め、許されたら 1 件予定する。 */
  readonly optIn: (choice: ReminderChoice) => Promise<Result<NotificationSettings, NotificationFailure>>;
  /** 1 回の操作でオフにし、予定を取り消す。 */
  readonly optOut: () => Promise<NotificationSettings>;
}

const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;
export const REMINDER_MESSAGE_MAX_LENGTH = 60;

export function createNotificationAdapter(platform: NotificationPlatform = UNSUPPORTED_NOTIFICATION_PLATFORM): NotificationAdapter {
  let current: NotificationSettings = DEFAULT_NOTIFICATION_SETTINGS;
  return {
    settings: () => current,
    optIn: async (choice) => {
      if (!TIME_PATTERN.test(choice.time)) {
        return err("invalid_time");
      }
      const message = choice.message.trim();
      if (message === "" || /[\r\n]/u.test(message) || countCharacters(message) > REMINDER_MESSAGE_MAX_LENGTH) {
        return err("invalid_message");
      }
      if (!platform.supported) {
        return err("unsupported");
      }
      try {
        if ((await platform.requestPermission()) !== "granted") {
          return err("permission_denied");
        }
        const reminder: ReminderChoice = { time: choice.time, message };
        await platform.scheduleDaily(reminder);
        current = { enabled: true, reminder };
        return ok(current);
      } catch {
        return err("unsupported");
      }
    },
    optOut: async () => {
      current = DEFAULT_NOTIFICATION_SETTINGS;
      try {
        await platform.cancelAll();
      } catch {
        // 取り消しに失敗しても、設定はオフのまま（次の起動時にも予定を作らない）。
      }
      return current;
    },
  };
}
