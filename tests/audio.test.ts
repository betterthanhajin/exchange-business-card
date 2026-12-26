import assert from "node:assert/strict";
import { test } from "node:test";
import { createAssembler, framePayload } from "../lib/audio-framing";
import { sendAudio } from "../lib/audio";

test("out-of-order fragments assemble once, while missing or mixed transfers stay incomplete", () => {
  const message = "W1." + "hello_world-9".repeat(100);
  const otherMessage = "W1." + "goodbye_world".repeat(100);
  const parts: ArrayBuffer[] = framePayload(message, 10, 34);
  const other: ArrayBuffer[] = framePayload(otherMessage, 11, 34);
  const assemble = createAssembler();
  const outputs = [];
  for (const frame of [...parts.slice(1).reverse(), parts[1], other[0], parts[0], ...parts]) {
    const result = assemble(frame);
    if (result) outputs.push(result);
  }
  assert.deepEqual(outputs, [message]);
});

test("malformed payloads and inconsistent fragments do not produce messages", () => {
  assert.throws(() => framePayload("W1.한글", 1, 34));
  assert.throws(() => framePayload("W1.valid\n", 1, 34));
  assert.throws(() => framePayload("W1." + "a".repeat(1598), 1, 34));
  const parts: ArrayBuffer[] = framePayload("W1." + "a".repeat(50), 1, 34);
  const conflicting = parts[0].slice(0);
  new Uint8Array(conflicting)[12] = "b".charCodeAt(0);
  const assemble = createAssembler();
  assert.equal(assemble(parts[0]), undefined);
  assert.equal(assemble(conflicting), undefined);
  for (const frame of parts.slice(1)) assert.equal(assemble(frame), undefined);
  assert.equal(assemble(new ArrayBuffer(2)), undefined);
});

test("sending repeats the same transfer and cancellation ignores late completion", () => {
  let destroyed = 0;
  const writes: ArrayBuffer[] = [];
  const audioSession = { type: "auto" };
  let done = 0;
  let complete = () => {};
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      navigator: { audioSession },
      Quiet: {
        transmitter: (options: { onFinish: () => void }) => {
          complete = options.onFinish;
          return {
            frameLength: 34,
            transmit: (data: ArrayBuffer) => {
              writes.push(data);
            },
            destroy: () => {
              destroyed++;
            },
          };
        },
      },
    },
  });
  try {
    const payload = "W1." + "a".repeat(70);
    const cleanup = sendAudio(
      payload,
      () => {
        done++;
      },
      assert.fail,
    );
    const sendingType = audioSession.type;
    cleanup();
    assert.equal(sendingType, "playback");
    assert.equal(audioSession.type, "auto");
    assert.equal(writes.length, 2);
    assert.deepEqual(writes[0], writes[1]);
    cleanup();
    complete();
    assert.equal(done, 0);
    assert.equal(destroyed, 1);
    sendAudio(
      payload,
      () => {
        done++;
      },
      assert.fail,
    );
    complete();
    assert.equal(audioSession.type, "auto");
    assert.equal(done, 1);
    assert.equal(destroyed, 2);
    let failed = false;
    sendAudio("invalid", assert.fail, () => {
      failed = true;
    });
    assert.ok(failed);
    assert.equal(audioSession.type, "auto");
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("progress counts only distinct, valid frames and stops after completion", () => {
  const progress: number[][] = [];
  const take = createAssembler((count, total) => progress.push([count, total]));
  const frames = framePayload("W1." + "x".repeat(50), 2, 34);
  for (const frame of [frames[2], frames[2], frames[1], new ArrayBuffer(1), ...frames]) take(frame);
  assert.deepEqual(progress, [
    [1, 3],
    [2, 3],
    [3, 3],
  ]);
});
