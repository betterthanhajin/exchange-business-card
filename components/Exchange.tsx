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
      <p>
        {link.length > 350
          ? "QR 코드를 눌러 크게 보여 주세요."
          : "상대방에게 QR 코드를 보여 주세요."}
      </p>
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
  const [audible, setAudible] = useState(false);
  const mode = audible ? "audible" : "ultrasonic";
  const [progress, setProgress] = useState("");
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
      setMessage("");
      setProgress("");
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

  useEffect(() => {
    if (sending || phase !== "active" || progress) return;
    const timer = setTimeout(() => {
      setProgress("아직 명함 신호가 없어요. 보내는 쪽에서 소리 모드로 전환해 다시 보내세요.");
    }, 9000);
    return () => clearTimeout(timer);
  }, [phase, sending, progress]);

  function activate() {
    setMessage("");
    setProgress("");
    if (phase === "failed") return setPhase("loading");
    if (running) {
      stop.current?.();
      setPhase("idle");
      return;
    }
    let receivedParts = false;
    function fail(error: Error) {
      setPhase("idle");
      if (!sending && error.name === "NotAllowedError") {
        setMessage("마이크 권한을 허용한 뒤 다시 시도하세요.");
      } else if (!sending && error.name === "NotReadableError") {
        setMessage("마이크 입력이 없어요. 이어폰 연결을 끊고 받기를 다시 누르세요.");
      } else if (sending && !audible && error.name === "NotSupportedError") {
        setMessage("이 출력 장치에서는 초음파를 쓸 수 없어요. 소리 모드로 전환해 주세요.");
      } else if (error.name === "TimeoutError") {
        setMessage("시간이 초과됐어요. 받기를 먼저 누르고 다시 보내세요.");
      } else {
        setMessage("소리 신호를 처리할 수 없어요. QR 코드를 이용해 주세요.");
      }
    }
    setPhase(sending ? "active" : "asking");
    stop.current = sending
      ? sendAudio(
          payload,
          () => {
            setPhase("idle");
            setMessage("신호 재생이 끝났어요. 상대방 화면에 명함이 떴는지 확인하세요.");
          },
          fail,
          mode,
        )
      : receiveAudio(
          () => {
            setMessage("");
            setPhase("active");
          },
          (data) => {
            const card = decodeCard(data);
            setPhase("idle");
            if (card) onCard(card);
            else setMessage("명함 정보를 읽지 못했어요. 다시 받아 주세요.");
          },
          fail,
          {
            onPermission: () => setMessage("마이크에 소리가 들어오는지 확인하고 있어요."),
            onCorrupt: () => {
              if (!receivedParts)
                setProgress("신호가 일부 끊겼어요. 두 기기를 가까이 두고 다시 보내세요.");
            },
            onProgress: (received, total) => {
              receivedParts = true;
              setProgress("명함을 받고 있어요. " + received + "/" + total + "조각");
            },
          },
        );
  }
  function guidance() {
    if (phase === "loading") return "소리 전송을 준비하고 있어요.";
    if (phase === "failed") return "소리 전송 기능을 불러오지 못했어요.";
    if (phase === "asking") return "마이크 사용을 허용해 주세요.";
    if (phase === "active" && sending && payload.startsWith("W2.")) {
      return "이미지도 보내고 있어요. 재생이 끝날 때까지 두 기기를 가까이 두세요.";
    }
    if (phase === "active")
      return sending
        ? "신호를 보내고 있어요. 두 기기를 가까이 두세요."
        : progress || "수신 준비 완료. 상대방이 지금 보내기를 누르면 돼요.";
    if (audible) return "받는 쪽은 그대로 두세요. 보낼 때 삐 소리가 나요.";
    return sending
      ? "수신 준비가 끝나면 가까이에서 보내세요. 무음 모드에서도 소리가 날 수 있어요."
      : "마이크로 초음파와 소리 모드를 함께 감지해요. 최대 60초간 기다려요.";
  }
  const label =
    phase === "loading"
      ? "준비 중"
      : phase === "failed"
        ? "다시 시도"
        : running
          ? "중지"
          : (audible ? "소리로 " : "초음파 ") + (sending ? "보내기" : "받기");
  return (
    <>
      <div className="stage">
        <div className={"signal " + (running ? "pulsing" : "")}>
          <Radio size={68} strokeWidth={1.6} />
        </div>
      </div>
      <p role="status">{message || guidance()}</p>
      <div className="actions">
        <button className="primary" onClick={activate} disabled={phase === "loading"}>
          {running ? <Square /> : <AudioLines />}
          {label}
        </button>
      </div>
      {sending && phase === "idle" && (
        <button
          type="button"
          className="text-button"
          onClick={() => {
            setAudible(!audible);
            setMessage("");
          }}
        >
          {audible ? "초음파로 전환" : "소리 모드로 전환"}
        </button>
      )}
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
        <Audio {...props} key={String(props.sending) + props.payload} />
      ) : props.sending ? (
        <Share key={props.link} {...props} />
      ) : (
        <Receive onCard={props.onCard} />
      )}
    </section>
  );
}
