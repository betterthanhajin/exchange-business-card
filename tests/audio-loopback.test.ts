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
      { rate: 48000, payload: "W1." + "b".repeat(150), channel: "right" },
      { rate: 48000, payload: "W1." + "c".repeat(150), channel: "late" },
      { rate: 48000, payload: "W1." + "d".repeat(150), channel: "noisy" },
      { rate: 48000, payload: "W1." + "e".repeat(150), channel: "audible" },
    ];
    const recovered: string[] = [];
    for (const { rate, payload, channel } of cases) {
      const mode = channel === "audible" ? "audible" : "ultrasonic";
      let seed = 1;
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
            { mode },
          );
        });
        cancelSend = sendAudio(
          payload,
          () => {
            done = true;
          },
          assert.fail,
          mode,
        );
        assert.ok(processorSize > 0);
        for (let tick = 0; tick < 200 && (!done || !received); tick++) {
          const samples = new Float32Array(processorSize);
          const right = new Float32Array(processorSize);
          const event = {
            inputBuffer: { getChannelData: () => samples },
            outputBuffer: { getChannelData: (ch = 0) => (ch === 1 ? right : samples) },
          };
          if (encoder?.connected) encoder.onaudioprocess?.(event);
          if (channel === "audible" && tick === 0) {
            const crossings = samples.reduce(
              (n, x, i) => n + Number(i > 0 && x > 0 && samples[i - 1] <= 0),
              0,
            );
            const frequency = (crossings * rate) / processorSize;
            assert.ok(
              frequency > 3400 && frequency < 5000,
              "audible carrier expected, got " + frequency,
            );
          }
          if (channel === "right") samples.set(right);
          if (channel === "late" && tick === 0) samples.fill(0);
          if (channel === "noisy") {
            for (let i = 0; i < samples.length; i++) {
              seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
              samples[i] = 0.032 * samples[i] + 0.001 * (seed / 2 ** 32 - 0.5) * Math.sqrt(12);
            }
          }
          if (decoder?.connected) decoder.onaudioprocess?.(event);
          while (queue.length) queue.shift()?.();
        }
        assert.equal(done, true, "sender flush at " + rate);
        if (received === payload) recovered.push(channel || String(rate));
      } finally {
        cancelSend();
        cancelReceive();
      }
    }
    assert.deepEqual(recovered, ["48000", "44100", "right", "late", "noisy", "audible"]);
    assert.equal(permissionRequests, cases.length);
    assert.equal(trackStops, cases.length);
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
    if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument);
    else Reflect.deleteProperty(globalThis, "document");
  }
});
