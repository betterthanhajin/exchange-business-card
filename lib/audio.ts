import { createAssembler, framePayload } from "./audio-framing";

type AudioResource = { destroy(): void };
type Quiet = {
  init(options: { profilesPrefix: string; memoryInitializerPrefix: string }): void;
  addReadyCallback(onReady: () => void, onError: (reason: string) => void): void;
  transmitter(options: {
    profile: string;
    clampFrame: boolean;
    onFinish: () => void;
    onError: (error: Error) => void;
  }): AudioResource & { frameLength: number; transmit(payload: ArrayBuffer): void };
  receiver(options: {
    profile: string;
    onCreate: () => void;
    onReceive: (frame: ArrayBuffer) => void;
    onCreateFail: (name: string) => void;
  }): AudioResource | undefined;
};

const ASSET_PREFIX = "/quietjs/";
const PROFILE = "ultrasonic";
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
) {
  let active = true;
  let resource: AudioResource | undefined;
  const cleanup = () => {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    resource?.destroy();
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

export function sendAudio(payload: string, onDone: () => void, onError: (error: Error) => void) {
  return runAttempt((finish) => {
    const quiet = getQuiet();
    const sender = quiet.transmitter({
      profile: PROFILE,
      clampFrame: false,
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
    } catch (error) {
      sender.destroy();
      throw error;
    }
    return sender;
  }, onError);
}

export function receiveAudio(
  onReady: () => void,
  onMessage: (payload: string) => void,
  onError: (error: Error) => void,
) {
  const assemble = createAssembler();
  return runAttempt(
    (finish) =>
      getQuiet().receiver({
        profile: PROFILE,
        onCreate: onReady,
        onReceive: (frame) => {
          const payload = assemble(frame);
          if (payload) finish(() => onMessage(payload));
        },
        onCreateFail: (name) => finish(() => onError(new DOMException("Audio input failed", name))),
      }),
    onError,
  );
}
