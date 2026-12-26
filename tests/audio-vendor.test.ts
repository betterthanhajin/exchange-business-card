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
