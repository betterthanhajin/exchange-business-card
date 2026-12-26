import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { loadAudio, receiveAudio, sendAudio } from "../lib/audio";

function asset(url: string) {
  assert.match(url, /^\/quietjs\/[\w.-]+$/);
  return readFileSync(new URL("../public" + url, import.meta.url));
}

type ProcessEvent = {
  inputBuffer: { getChannelData(): Float32Array };
  outputBuffer: { getChannelData(): Float32Array };
};

class AudioNode {
  connected = false;
  onaudioprocess: ((event: ProcessEvent) => void) | null = null;
  gain = { value: 1 };
  frequency = { value: 0 };

  connect() {
    this.connected = true;
  }
  disconnect() {
    this.connected = false;
  }
}

test("bundled Quiet modem round-trips ultrasound PCM with a simulated microphone", async () => {
  const queue: (() => void)[] = [];
  let processorSize = 0;
  let sampleRate = 48000;
  let decoder: AudioNode | undefined;
  let encoder: AudioNode | undefined;
  let permissionRequests = 0;
  let trackStops = 0;
  class AudioContext {
    state = "running";
    get sampleRate() {
      return sampleRate;
    }
    destination = new AudioNode();

    createScriptProcessor(size: number, _inputs: number, outputs: number) {
      processorSize = size;
      const processor = new AudioNode();
      if (outputs === 1) decoder = processor;
      else encoder = processor;
      return processor;
    }
    createGain() {
      return new AudioNode();
    }
    createOscillator() {
      return new AudioNode();
    }
    createMediaStreamSource() {
      return new AudioNode();
    }
  }

  class XMLHttpRequest {
    url = "";
    status = 0;
    responseType = "";
    responseText = "";
    response?: ArrayBuffer;
    onload?: () => void;
    overrideMimeType() {}
    open(_method: string, url: string) {
      this.url = url;
    }
    send() {
      const data = asset(this.url);
      this.status = 200;
      if (this.responseType === "arraybuffer") {
        this.response = new Uint8Array(data).buffer;
      } else {
        this.responseText = data.toString();
      }
      queueMicrotask(() => this.onload?.());
    }
  }

  type Script = { src: string; onload(): void };
  const document = {
    currentScript: { src: "" },
    createElement: () => ({}),
    head: {
      append(element: Script) {
        document.currentScript.src = element.src;
        vm.runInContext(asset(element.src).toString(), context, { filename: element.src });
        element.onload();
      },
    },
  };
  const context = vm.createContext({
    AudioContext,
    XMLHttpRequest,
    document,
    console,
    setTimeout: (callback: () => void) => queue.push(callback),
    navigator: {
      mediaDevices: {
        getUserMedia() {
          permissionRequests++;
          return Promise.resolve({
            getTracks: () => [
              {
                stop: () => {
                  trackStops++;
                },
              },
            ],
          });
        },
      },
    },
  });
  context.window = context;
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "window", { value: context, configurable: true });
  Object.defineProperty(globalThis, "document", { value: document, configurable: true });
  try {
    await loadAudio();
    assert.equal(permissionRequests, 0);
    const cases = [
      { rate: 48000, payload: "W1." + "abcdEFGH_12345678-".repeat(88) + "abcdefghijklm" },
      { rate: 44100, payload: "W1." + "abcdEFGH_12345678-".repeat(7) },
    ];
    for (const { rate, payload } of cases) {
      sampleRate = rate;
      let received: string | undefined;
      let done = false;
      let cancelReceive = () => {};
      let cancelSend = () => {};
      try {
        await new Promise<void>((resolve, reject) => {
          cancelReceive = receiveAudio(
            resolve,
            (message) => {
              received = message;
            },
            reject,
          );
        });
        cancelSend = sendAudio(
          payload,
          () => {
            done = true;
          },
          assert.fail,
        );
        assert.ok(processorSize > 0);
        for (let tick = 0; tick < 200 && (!done || !received); tick++) {
          const samples = new Float32Array(processorSize);
          const event = {
            inputBuffer: { getChannelData: () => samples },
            outputBuffer: { getChannelData: () => samples },
          };
          if (encoder?.connected) encoder.onaudioprocess?.(event);
          if (decoder?.connected) decoder.onaudioprocess?.(event);
          while (queue.length) queue.shift()?.();
        }
        assert.equal(done, true, "sender flush at " + rate);
        assert.equal(received, payload, "received payload at " + rate);
      } finally {
        cancelSend();
        cancelReceive();
      }
    }
    assert.equal(permissionRequests, cases.length);
    assert.equal(trackStops, cases.length);
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
    if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument);
    else Reflect.deleteProperty(globalThis, "document");
  }
});
