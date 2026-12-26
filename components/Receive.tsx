import { useEffect, useRef, useState } from "react";
import { ImagePlus, ScanLine, VideoOff } from "lucide-react";
import { type Card, readLink } from "@/lib/card";

async function scan(source: CanvasImageSource, width: number, height: number) {
  const { default: jsQR } = await import("jsqr");
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1280 / Math.max(width, height));
  canvas.width = Math.round(scale * width);
  canvas.height = Math.round(scale * height);
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const frame = context.getImageData(0, 0, canvas.width, canvas.height);
  const qr = jsQR(frame.data, frame.width, frame.height, { inversionAttempts: "dontInvert" });
  return qr && readLink(qr.data);
}

export function Receive({ onCard }: { onCard: (card: Card) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const accept = useRef(onCard);
  accept.current = onCard;

  useEffect(() => {
    if (!camera) return;
    let active = true;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const element = video.current!;
    function stop() {
      active = false;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      if (element.srcObject === stream) element.srcObject = null;
    }
    function exit() {
      stop();
      setCamera(false);
    }
    function failure() {
      if (!active) return;
      exit();
      setMessage("카메라를 열 수 없어요. 권한을 확인하거나 QR 이미지를 선택해 주세요.");
    }
    async function read() {
      if (!active) return;
      const card =
        element.videoWidth && (await scan(element, element.videoWidth, element.videoHeight));
      if (!active) return;
      if (card) {
        exit();
        accept.current(card);
      } else timer = setTimeout(() => read().catch(failure), 220);
    }
    async function start() {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      if (!active) return stop();
      element.srcObject = stream;
      await element.play();
      await read();
    }
    void start().catch(failure);
    const hide = () => {
      if (document.hidden) exit();
    };
    window.addEventListener("pagehide", exit);
    document.addEventListener("visibilitychange", hide);
    return () => {
      stop();
      window.removeEventListener("pagehide", exit);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [camera]);

  async function load(file: File) {
    setBusy(true);
    setMessage("");
    try {
      if (file.size > 12000000) throw new Error();
      const img = await createImageBitmap(file);
      const card = await scan(img, img.width, img.height).finally(() => img.close());
      if (!card) throw new Error();
      if (video.current) onCard(card);
    } catch {
      setMessage("Wavecard QR 코드를 찾지 못했어요. 12MB 이하의 선명한 이미지를 선택해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="stage">
        <video ref={video} muted playsInline hidden={!camera} />
        {!camera && (
          <div className="signal">
            <ScanLine size={64} strokeWidth={1.5} />
          </div>
        )}
      </div>
      <p role="status">
        {message || (busy ? "이미지를 읽고 있어요." : "상대방의 명함 QR 코드를 스캔하세요.")}
      </p>
      <div className="actions">
        <button
          className="primary"
          disabled={busy}
          onClick={() => {
            setMessage("");
            setCamera(!camera);
          }}
        >
          {camera ? (
            <>
              <VideoOff />
              카메라 끄기
            </>
          ) : (
            <>
              <ScanLine />
              카메라 켜기
            </>
          )}
        </button>
        {!camera && (
          <label className="icon-button" title="QR 이미지 선택">
            <ImagePlus />
            <input
              type="file"
              aria-label="QR 이미지 선택"
              accept="image/*"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void load(file);
                event.target.value = "";
              }}
            />
          </label>
        )}
      </div>
    </>
  );
}
