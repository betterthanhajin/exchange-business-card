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

test("sending plays framed data once and cancellation ignores late completion", () => {
  let destroyed = 0;
  let wroteBytes = 0;
  let done = 0;
  let complete = () => {};
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      Quiet: {
        transmitter: (options: { onFinish: () => void }) => {
          complete = options.onFinish;
          return {
            frameLength: 34,
            transmit: (data: ArrayBuffer) => {
              wroteBytes += data.byteLength;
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
    assert.ok(wroteBytes > payload.length);
    cleanup();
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
    assert.equal(done, 1);
    assert.equal(destroyed, 2);
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
