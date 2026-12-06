/**
 * クライアント完結の穏やかな Web Audio 呼吸・移行ペース音アダプタ（外部 API・外部音源なし）。
 * - 既定は完全無音（optIn === true かつ明示開始のときだけ Web Audio Context を起動する）。
 * - 低域通過フィルタを通した柔らかな倍音うねり（吸う 4 秒／吐く 6 秒）または短い合図音のみを生成し、
 *   無音切替・停止・画面離脱時はクリック音を出さず速やかに音量を 0 へ落として停止する。
 * - AudioContext 非対応環境（一部テスト・旧端末）では静かに no-op で安全に動作する。
 */

export type AudioPacerKind = "breathing_60s" | "breath_4_6" | "transition_3m" | "anchor_chime";

export interface AudioPacerController {
  readonly isSupported: () => boolean;
  readonly isPlaying: () => boolean;
  readonly start: (kind: AudioPacerKind) => boolean;
  readonly stop: () => void;
}

interface MinimalAudioContext {
  readonly currentTime: number;
  readonly destination: AudioNode;
  readonly state: string;
  readonly createOscillator: () => OscillatorNode;
  readonly createGain: () => GainNode;
  readonly createBiquadFilter: () => BiquadFilterNode;
  readonly resume: () => Promise<void>;
  readonly close: () => Promise<void>;
}

function getAudioContextCtor(): (new () => MinimalAudioContext) | undefined {
  const win = globalThis as typeof globalThis & {
    AudioContext?: new () => MinimalAudioContext;
    webkitAudioContext?: new () => MinimalAudioContext;
  };
  return win.AudioContext ?? win.webkitAudioContext;
}

export function createWebAudioPacer(): AudioPacerController {
  let ctx: MinimalAudioContext | undefined;
  let activeMaster: GainNode | undefined;
  let intervalId: ReturnType<typeof setInterval> | undefined;
  let playing = false;

  const playSoftBreathCycle = (audioCtx: MinimalAudioContext, kind: AudioPacerKind): void => {
    const now = audioCtx.currentTime;
    const filter = audioCtx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(kind === "anchor_chime" ? 720 : 480, now);

    const master = audioCtx.createGain();
    activeMaster = master;
    master.gain.setValueAtTime(0.0001, now);

    const oscRoot = audioCtx.createOscillator();
    oscRoot.type = "sine";
    const oscFifth = audioCtx.createOscillator();
    oscFifth.type = "triangle";

    const baseFreq = kind === "anchor_chime" ? 261.63 : kind === "transition_3m" ? 220.0 : 196.0;
    oscRoot.frequency.setValueAtTime(baseFreq, now);
    oscFifth.frequency.setValueAtTime(baseFreq * 1.5, now);

    const fifthGain = audioCtx.createGain();
    fifthGain.gain.setValueAtTime(0.22, now);

    oscRoot.connect(filter);
    oscFifth.connect(fifthGain);
    fifthGain.connect(filter);
    filter.connect(master);
    master.connect(audioCtx.destination);

    if (kind === "anchor_chime") {
      // 短い穏やかな合図（約 3.2 秒で減衰）
      master.gain.exponentialRampToValueAtTime(0.045, now + 0.15);
      master.gain.exponentialRampToValueAtTime(0.0001, now + 3.2);
      oscRoot.start(now);
      oscFifth.start(now);
      oscRoot.stop(now + 3.3);
      oscFifth.stop(now + 3.3);
      return;
    }

    // 4 秒吸って 6 秒吐く穏やかな波（音量は極めて小さく保つ）
    master.gain.exponentialRampToValueAtTime(0.04, now + 3.8);
    oscRoot.frequency.linearRampToValueAtTime(baseFreq * 1.122, now + 4.0);
    oscFifth.frequency.linearRampToValueAtTime(baseFreq * 1.5 * 1.122, now + 4.0);

    master.gain.exponentialRampToValueAtTime(0.0001, now + 9.6);
    oscRoot.frequency.linearRampToValueAtTime(baseFreq, now + 9.6);
    oscFifth.frequency.linearRampToValueAtTime(baseFreq * 1.5, now + 9.6);

    oscRoot.start(now);
    oscFifth.start(now);
    oscRoot.stop(now + 9.8);
    oscFifth.stop(now + 9.8);
  };

  const stop = (): void => {
    playing = false;
    if (intervalId !== undefined) {
      clearInterval(intervalId);
      intervalId = undefined;
    }
    const masterToFade = activeMaster;
    activeMaster = undefined;
    if (ctx !== undefined) {
      const toClose = ctx;
      ctx = undefined;
      let faded = false;
      if (masterToFade !== undefined) {
        try {
          const t = toClose.currentTime;
          if (typeof masterToFade.gain.cancelScheduledValues === "function") {
            masterToFade.gain.cancelScheduledValues(t);
          }
          masterToFade.gain.setValueAtTime(Math.max(0.0001, masterToFade.gain.value || 0.01), t);
          masterToFade.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
          faded = true;
        } catch {
          faded = false;
        }
      }
      const closeNow = (): void => {
        void toClose.close().catch(() => {
          // ignore close error
        });
      };
      if (faded) {
        setTimeout(closeNow, 45);
      } else {
        closeNow();
      }
    }
  };

  return {
    isSupported: () => getAudioContextCtor() !== undefined,
    isPlaying: () => playing,
    start: (kind: AudioPacerKind) => {
      stop();
      const Ctor = getAudioContextCtor();
      if (Ctor === undefined) {
        return false;
      }
      try {
        const audioCtx = new Ctor();
        ctx = audioCtx;
        playing = true;
        if (audioCtx.state === "suspended") {
          void audioCtx.resume().catch(() => {
            // ignore
          });
        }
        playSoftBreathCycle(audioCtx, kind);
        if (kind !== "anchor_chime") {
          intervalId = setInterval(() => {
            if (ctx !== undefined && playing) {
              playSoftBreathCycle(ctx, kind);
            }
          }, 10_000);
        }
        return true;
      } catch {
        stop();
        return false;
      }
    },
    stop,
  };
}
