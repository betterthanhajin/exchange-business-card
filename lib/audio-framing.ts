// Quiet sends and receives whole frames and validates each with the profile's CRC.
const FRAME_SIZE = 34;
const HEADER_SIZE = 8;
const BODY_SIZE = FRAME_SIZE - HEADER_SIZE;
const MAX_PAYLOAD_SIZE = 1600;
const MAX_FRAMES = Math.ceil(MAX_PAYLOAD_SIZE / BODY_SIZE);
const MAX_TRANSFERS = 8;
const MAGIC = 0x5741; // WA
const ASCII_CARD = /^W1\.[A-Za-z0-9_-]+$/;

export function framePayload(payload: string, id: number, frameLength: number): ArrayBuffer[] {
  if (!ASCII_CARD.test(payload) || payload.length > MAX_PAYLOAD_SIZE) {
    throw new Error("Invalid audio payload");
  }
  if (frameLength !== FRAME_SIZE) {
    throw new Error("Unsupported Quiet frame size");
  }
  const frames = [];
  const count = Math.ceil(payload.length / BODY_SIZE);
  for (let index = 0; index < count; index++) {
    const body = payload.slice(index * BODY_SIZE, (index + 1) * BODY_SIZE);
    const frame = new ArrayBuffer(HEADER_SIZE + body.length);
    const view = new DataView(frame);
    view.setUint16(0, MAGIC);
    view.setUint32(2, id);
    view.setUint8(6, index);
    view.setUint8(7, count);
    for (let offset = 0; offset < body.length; offset++) {
      view.setUint8(HEADER_SIZE + offset, body.charCodeAt(offset));
    }
    frames.push(frame);
  }
  return frames;
}

type Transfer = {
  parts: Map<number, string>;
  count: number;
  closed: boolean;
};

export function createAssembler(onProgress?: (received: number, total: number) => void) {
  const transfers = new Map<number, Transfer>();

  return (frame: ArrayBuffer): string | undefined => {
    if (frame.byteLength <= HEADER_SIZE || frame.byteLength > FRAME_SIZE) return;
    const view = new DataView(frame);
    if (view.getUint16(0) !== MAGIC) return;

    const id = view.getUint32(2);
    const index = view.getUint8(6);
    const count = view.getUint8(7);
    if (count === 0 || count > MAX_FRAMES || index >= count) return;
    if (index < count - 1 && frame.byteLength !== FRAME_SIZE) return;
    const body = String.fromCharCode(...Array.from(new Uint8Array(frame, HEADER_SIZE)));
    if (!/^[A-Za-z0-9_.-]+$/.test(body)) return;

    let transfer = transfers.get(id);
    if (!transfer) {
      if (transfers.size === MAX_TRANSFERS) {
        const oldest = transfers.keys().next();
        if (!oldest.done) transfers.delete(oldest.value);
      }
      transfer = { parts: new Map(), count, closed: false };
      transfers.set(id, transfer);
    }
    if (transfer.closed) return;

    const previous = transfer.parts.get(index);
    if (count !== transfer.count || (previous !== undefined && previous !== body)) {
      transfer.parts.clear();
      transfer.closed = true;
      return;
    }
    if (previous !== undefined) return;
    transfer.parts.set(index, body);
    onProgress?.(transfer.parts.size, count);
    if (transfer.parts.size !== count) return;

    const payload = Array.from({ length: count }, (_, part) => transfer.parts.get(part)).join("");
    transfer.parts.clear();
    transfer.closed = true;
    if (payload.length <= MAX_PAYLOAD_SIZE && ASCII_CARD.test(payload)) return payload;
  };
}
