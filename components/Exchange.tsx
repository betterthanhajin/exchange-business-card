import { useEffect, useRef, useState } from "react";
import {
  AudioLines,
  Check,
  Download,
  Link2,
  Maximize2,
  QrCode,
  Share2,
  Square,
  Radio,
} from "lucide-react";
import { QRCodeCanvas, QRCodeSVG } from "qrcode.react";
import { Card, decodeCard } from "@/lib/card";
import { loadAudio, receiveAudio, sendAudio } from "@/lib/audio";
import { Receive } from "./Receive";

type Props = {
  sending: boolean;
  paused: boolean;
  payload: string;
  link: string;
  onCard: (card: Card) => void;
  expand: () => void;
};

export function QR({ link }: { link: string }) {
  return (
    <div className="qr">
      {link && (
        <QRCodeSVG
          title="명함 QR 코드"
          size={560}
          value={link}
          marginSize={4}
          level="M"
          fgColor="#101725"
        />
      )}
    </div>
  );
}

export function PrintableQR({ link }: { link: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  function save() {
    if (!canvas.current) return;
    const download = document.createElement("a");
    download.href = canvas.current.toDataURL("image/png");
    download.download = "wavecard-qr.png";
    download.click();
  }
  return (
    <>
      <QRCodeCanvas
        ref={canvas}
        value={link}
        size={720}
        marginSize={4}
        level="M"
        fgColor="#101725"
        style={{ width: "100%", height: "auto" }}
      />
      <button className="primary" onClick={save}>
        <Download />
        QR 이미지 저장
      </button>
    </>
  );
}

function Share({ link, expand }: Pick<Props, "link" | "expand">) {
  const [status, setStatus] = useState<"copied" | "manual" | "idle">("idle");
  useEffect(() => {
    if (status !== "copied") return;
    const timer = setTimeout(() => setStatus("idle"), 2000);
    return () => clearTimeout(timer);
  }, [status]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setStatus("copied");
    } catch {
      setStatus("manual");
    }
  }
  async function share() {
    if (!navigator.share) return expand();
    try {
      await navigator.share({ title: "Wavecard 명함", url: link });
    } catch (e) {
      if (!(e instanceof Error) || e.name !== "AbortError") setStatus("manual");
    }
  }
  return (
    <>
      <div className="stage">
        <button className="qr-button" aria-label="QR 코드 확대" onClick={expand} disabled={!link}>
          <QR link={link} />
          <Maximize2 size={16} />
        </button>
      </div>
      <p>상대방에게 QR 코드를 보여 주세요.</p>
      <div className="actions">
        <button className="primary" disabled={!link} onClick={copy} aria-live="polite">
          {status === "copied" ? (
            <>
              <Check />
              복사했어요
            </>
          ) : (
            <>
              <Link2 />
              링크 복사
            </>
          )}
        </button>
        <button
          className="icon-button"
          aria-label="명함 공유"
          title="명함 공유"
          disabled={!link}
          onClick={share}
        >
          <Share2 />
        </button>
      </div>
      {status === "manual" && (
        <label className="manual">
          링크를 길게 눌러 복사하세요.
          <input value={link} readOnly onFocus={(e) => e.target.select()} />
        </label>
      )}
    </>
  );
}

function Audio({ sending, payload, onCard }: Pick<Props, "sending" | "payload" | "onCard">) {
  const [phase, setPhase] = useState<"loading" | "failed" | "idle" | "asking" | "active">(
    "loading",
  );
  const [message, setMessage] = useState("");
  const stop = useRef<() => void>();
  const running = phase === "active" || phase === "asking";

  useEffect(() => {
    if (phase !== "loading") return;
    let current = true;
    loadAudio().then(
      () => {
        if (current) setPhase("idle");
      },
      () => {
        if (current) setPhase("failed");
      },
    );
    return () => {
      current = false;
    };
  }, [phase]);

  useEffect(() => {
    const exit = () => {
      stop.current?.();
      setPhase((v) => (v === "asking" || v === "active" ? "idle" : v));
    };
    const hide = () => {
      if (document.hidden) exit();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", exit);
    return () => {
      stop.current?.();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", exit);
    };
  }, []);

  function activate() {
    setMessage("");
    if (phase === "failed") return setPhase("loading");
    if (running) {
      stop.current?.();
      setPhase("idle");
      return;
    }
    function fail(error: Error) {
      setPhase("idle");
      setMessage(
        error.name === "NotAllowedError"
          ? "마이크 권한을 허용한 뒤 다시 시도하세요."
          : error.name === "TimeoutError"
            ? "시간이 초과됐어요. 두 기기를 가까이 두고 다시 시도하세요."
            : "이 기기에서 초음파를 사용할 수 없어요. QR 코드를 이용해 주세요.",
      );
    }
    setPhase(sending ? "active" : "asking");
    stop.current = sending
      ? sendAudio(
          payload,
          () => {
            setPhase("idle");
            setMessage("신호를 보냈어요. 상대방이 명함을 받았는지 확인하세요.");
          },
          fail,
        )
      : receiveAudio(
          () => setPhase("active"),
          (data) => {
            const card = decodeCard(data);
            setPhase("idle");
            if (card) onCard(card);
            else setMessage("명함 정보를 읽지 못했어요. 다시 받아 주세요.");
          },
          fail,
        );
  }
  const label =
    phase === "loading"
      ? "준비 중"
      : phase === "failed"
        ? "다시 시도"
        : running
          ? "중지"
          : sending
            ? "초음파 보내기"
            : "초음파 받기";
  return (
    <>
      <div className="stage">
        <div className={"signal " + (running ? "pulsing" : "")}>
          <Radio size={68} strokeWidth={1.6} />
        </div>
      </div>
      <p role="status">
        {message ||
          (phase === "failed"
            ? "초음파 기능을 불러오지 못했어요."
            : phase === "asking"
              ? "마이크 사용을 허용해 주세요."
              : running
                ? sending
                  ? "신호를 보내고 있어요."
                  : "근처에서 보내는 명함을 기다리고 있어요."
                : sending
                  ? "상대방이 받기를 누르면 가까이에서 보내세요. 주변 기기도 받을 수 있어요."
                  : "버튼을 누르면 마이크로 최대 60초간 명함을 받아요.")}
      </p>
      <div className="actions">
        <button className="primary" onClick={activate} disabled={phase === "loading"}>
          {running ? <Square /> : <AudioLines />}
          {label}
        </button>
      </div>
    </>
  );
}

export function Exchange(props: Props) {
  const [sound, setSound] = useState(false);
  return (
    <section className="panel" aria-label={props.sending ? "명함 보내기" : "명함 받기"}>
      <div className="switch" role="group" aria-label="교환 방식">
        <button aria-pressed={!sound} onClick={() => setSound(false)}>
          <QrCode />
          QR 코드
        </button>
        <button aria-pressed={sound} onClick={() => setSound(true)}>
          <AudioLines />
          초음파
        </button>
      </div>
      {props.paused && (sound || !props.sending) ? (
        <div className="paused" />
      ) : sound ? (
        <Audio {...props} key={props.payload} />
      ) : props.sending ? (
        <Share key={props.link} {...props} />
      ) : (
        <Receive onCard={props.onCard} />
      )}
    </section>
  );
}
