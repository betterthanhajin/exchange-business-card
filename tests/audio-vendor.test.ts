import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const script = readFileSync(new URL("../public/quietjs/quiet.js", import.meta.url), "utf8");

test("Quiet starts capture only on receiver creation, can retry denial, and stops late grants", async () => {
  let requests = 0;
  let stopped = 0;
  let latest = { resolve: (_: unknown) => {}, reject: (_: unknown) => {} };
  const stream = {
    getTracks: () => [
      {
        stop: () => {
          stopped++;
        },
      },
    ],
  };
  const mediaDevices = {
    getUserMedia() {
      requests++;
      return new Promise((resolve, reject) => {
        latest = { resolve, reject };
      });
    },
  };
  const node = { connect() {}, disconnect() {}, gain: { value: 1 } };
  class AudioContext {
    state = "running";
    sampleRate = 48000;
    createScriptProcessor() {
      return node;
    }
    createGain() {
      return node;
    }
    createMediaStreamSource() {
      return node;
    }
  }
  const sandbox = { navigator: { mediaDevices }, AudioContext, setTimeout, window: {} };
  sandbox.window = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(script, context);
  context.Module.intArrayFromString = () => [];
  context.Module.ccall = () => 1;
  const failures: string[] = [];
  let ready = 0;
  const options = {
    profile: {},
    onReceive: () => assert.fail("Unexpected decode"),
    onCreate: () => {
      ready++;
    },
    onCreateFail: (name: string) => {
      failures.push(name);
    },
  };
  assert.equal(requests, 0);
  context.Quiet.receiver(options);
  assert.equal(requests, 1);
  latest.reject({ name: "NotAllowedError" });
  await Promise.resolve();
  assert.deepEqual(failures, ["NotAllowedError"]);
  const canceled = context.Quiet.receiver(options);
  assert.equal(requests, 2);
  canceled.destroy();
  latest.resolve(stream);
  await Promise.resolve();
  assert.equal(stopped, 1);
  assert.equal(ready, 0);
  const active = context.Quiet.receiver(options);
  latest.resolve(stream);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(ready, 1);
  active.destroy();
  active.destroy();
  assert.equal(stopped, 2);
});

test("resumes an interrupted context after mic permission and waits for live input", async () => {
  let resumes = 0;
  let live = 0;
  let created = 0;
  let stopped = 0;
  const failures: string[] = [];
  const rates: number[] = [];
  let ended = () => {};
  const node = {
    connect() {},
    disconnect() {},
    gain: { value: 1 },
    onaudioprocess: null as null | ((event: unknown) => void),
  };
  class AudioContext {
    state = "running";
    sampleRate = 44100;
    constructor() {
      current = this;
    }
    async resume() {
      resumes++;
      this.state = "running";
    }
    createScriptProcessor() {
      return node;
    }
    createGain() {
      return node;
    }
    createMediaStreamSource() {
      return node;
    }
  }
  let current: AudioContext;
  const track = {
    stop: () => {
      stopped++;
    },
    addEventListener: (event: string, fn: () => void) => {
      if (event === "ended") ended = fn;
    },
    removeEventListener() {},
  };
  const mediaDevices = {
    async getUserMedia() {
      current.state = "interrupted";
      current.sampleRate = 48000;
      return { getTracks: () => [track] };
    },
  };
  const context = vm.createContext({ navigator: { mediaDevices }, AudioContext, setTimeout });
  context.window = context;
  vm.runInContext(script, context);
  context.Module.intArrayFromString = () => [];
  context.Module.HEAPF32 = new Float32Array(32768);
  context.Module.ccall = (name: string, _: unknown, _types: unknown, params: number[]) => {
    if (name === "quiet_decoder_create") rates.push(params[1]);
    if (name === "quiet_decoder_recv") return -1;
    return 4;
  };
  const receiver = context.Quiet.receiver({
    profile: {},
    onCreate: () => {
      created++;
    },
    onInput: () => {
      live++;
    },
    onCreateFail: (name: string) => failures.push(name),
  });
  await new Promise((resolve) => setTimeout(resolve, 15));
  try {
    assert.equal(resumes, 1);
    assert.deepEqual(rates, [48000]);
    assert.equal(created, 1);
    const samples = new Float32Array(16384);
    const feed = () => node.onaudioprocess?.({ inputBuffer: { getChannelData: () => samples } });
    feed();
    assert.equal(live, 0);
    samples[200] = 0.0001;
    feed();
    feed();
    assert.equal(live, 1);
    ended();
    assert.deepEqual(failures, ["NotReadableError"]);
    assert.equal(stopped, 1);
  } finally {
    receiver.destroy();
  }
});
