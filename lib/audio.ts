import { createAssembler, framePayload } from "./audio-framing";

type AudioResource = { destroy(): void };
type Quiet = {
  init(options: { profilesPrefix: string; memoryInitializerPrefix: string }): void;
  addReadyCallback(onReady: () => void, onError: (reason: string) => void): void;
  transmitter(options: {
    profile: string;
    clampFrame: boolean;
    buffered: boolean;
    onFinish: () => void;
    onError: (error: Error) => void;
  }): AudioResource & { frameLength: number; transmit(payload: ArrayBuffer): void };
  receiver(options: {
    profiles: AudioMode[];
    workletURL: string;
    onInput: () => void;
    onReceiveFail: () => void;
    onCreate: () => void;
    onReceive: (frame: ArrayBuffer) => void;
    onCreateFail: (name: string) => void;
  }): AudioResource | undefined;
};

const ASSET_PREFIX = "/quietjs/";
export type AudioMode = "ultrasonic" | "audible";
// At 19 kHz, a 34-byte frame takes about 0.51 s. Reserve time for playback
// startup and flushing inside the 60 s timeout, even for large photo links.
const FRAME_BUDGET = 80;
const ATTEMPT_TIMEOUT = 60_000;
const LOAD_TIMEOUT = 15_000;
let loading: Promise<void> | undefined;

function getQuiet() {
  const quiet = (window as Window & { Quiet?: Quiet }).Quiet;
  if (!quiet) throw new Error("Quiet is not loaded");
  return quiet;
}

function loadScript(filename: string) {
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      clearTimeout(timer);
      script.remove();
      reject(new Error("Could not load " + filename));
    };
    const timer = setTimeout(fail, LOAD_TIMEOUT);
    script.src = ASSET_PREFIX + filename;
    script.onload = () => {
      clearTimeout(timer);
      resolve();
    };
    script.onerror = fail;
    document.head.append(script);
  });
}

export function loadAudio(): Promise<void> {
  if (!loading) {
    loading = (async () => {
      await loadScript("quiet.js");
      const quiet = getQuiet();
      quiet.init({ profilesPrefix: ASSET_PREFIX, memoryInitializerPrefix: ASSET_PREFIX });
      await new Promise<void>((resolve, reject) => {
        const fail = (error: Error) => {
          clearTimeout(timer);
          reject(error);
        };
        const timer = setTimeout(
          () => fail(new Error("Quiet initialization timed out")),
          LOAD_TIMEOUT,
        );
        quiet.addReadyCallback(
          () => {
            clearTimeout(timer);
            resolve();
          },
          (reason) => fail(new Error(reason)),
        );
        void loadScript("quiet-emscripten.js").catch(fail);
      });
    })().catch((error: unknown) => {
      loading = undefined;
      throw error;
    });
  }
  return loading;
}

type Finish = (callback: () => void) => void;

function runAttempt(
  start: (finish: Finish) => AudioResource | undefined,
  onError: (error: Error) => void,
  onCleanup?: () => void,
) {
  let active = true;
  let resource: AudioResource | undefined;
  const cleanup = () => {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    try {
      resource?.destroy();
    } finally {
      onCleanup?.();
    }
  };
  const finish: Finish = (callback) => {
    if (!active) return;
    cleanup();
    callback();
  };
  const timer = setTimeout(() => {
    finish(() => onError(new DOMException("Audio exchange timed out", "TimeoutError")));
  }, ATTEMPT_TIMEOUT);
  try {
    resource = start(finish);
    if (!active) resource?.destroy();
  } catch (error) {
    finish(() => onError(error instanceof Error ? error : new Error(String(error))));
  }
  return cleanup;
}

// Request media playback for this gesture on Safari. This never changes system volume.
function beginPlaybackSession() {
  const session = (window.navigator as Navigator & { audioSession?: { type: string } })
    ?.audioSession;
  if (!session) return;
  const previous = session.type;
  try {
    session.type = "playback";
  } catch {
    return; // Some browsers expose a read-only session.
  }
  return () => {
    try {
      if (session.type === "playback") session.type = previous;
    } catch {
      // The page may already be closing.
    }
  };
}

export function sendAudio(
  payload: string,
  onDone: () => void,
  onError: (error: Error) => void,
  mode: AudioMode = "ultrasonic",
) {
  return runAttempt(
    (finish) => {
      const quiet = getQuiet();
      const sender = quiet.transmitter({
        profile: mode,
        clampFrame: false,
        buffered: true,
        onFinish: () => finish(onDone),
        onError: (error) => finish(() => onError(error)),
      });
      try {
        const id = crypto.getRandomValues(new Uint32Array(1))[0];
        const frames = framePayload(payload, id, sender.frameLength);
        const size = frames.reduce((total, frame) => total + frame.byteLength, 0);
        const bytes = new Uint8Array(size);
        let offset = 0;
        for (const frame of frames) {
          bytes.set(new Uint8Array(frame), offset);
          offset += frame.byteLength;
        }
        sender.transmit(bytes.buffer);
        // Keep the transfer ID so a late listener can fill gaps from the replay.
        // Separate calls keep the final short frame from swallowing the next header.
        const replayCount = Math.min(frames.length, FRAME_BUDGET - frames.length);
        if (replayCount > 0)
          sender.transmit(bytes.buffer.slice(0, replayCount * sender.frameLength));
      } catch (error) {
        sender.destroy();
        throw error;
      }
      return sender;
    },
    onError,
    beginPlaybackSession(),
  );
}

export function receiveAudio(
  onReady: () => void,
  onMessage: (payload: string) => void,
  onError: (error: Error) => void,
  options: {
    onPermission?: () => void;
    onCorrupt?: () => void;
    onProgress?: (received: number, total: number) => void;
  } = {},
) {
  const assemble = createAssembler(options.onProgress);
  return runAttempt((finish) => {
    let inputTimer: ReturnType<typeof setTimeout> | undefined;
    const fail = (name: string) =>
      finish(() => onError(new DOMException("Audio input failed", name)));
    const receiver = getQuiet().receiver({
      profiles: ["ultrasonic", "audible"],
      workletURL: ASSET_PREFIX + "wavecard-input.js",
      onCreate: () => {
        options.onPermission?.();
        inputTimer = setTimeout(() => fail("NotReadableError"), 6000);
      },
      onInput: () => {
        clearTimeout(inputTimer);
        onReady();
      },
      onReceiveFail: () => options.onCorrupt?.(),
      onReceive: (frame) => {
        const payload = assemble(frame);
        if (payload) finish(() => onMessage(payload));
      },
      onCreateFail: fail,
    });
    return {
      destroy() {
        clearTimeout(inputTimer);
        receiver?.destroy();
      },
    };
  }, onError);
}
