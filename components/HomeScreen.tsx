import { useEffect, useState } from "react";
import type { Card } from "@/lib/card";
import { readOwnCardLink } from "@/lib/home-screen";
import { BusinessCard } from "./BusinessCard";

export function useHomeScreen() {
  const [installed, setInstalled] = useState(false);
  const [ios, setIos] = useState(false);
  const [offlineReady, setOfflineReady] = useState(false);

  useEffect(() => {
    const platform = navigator as Navigator & { standalone?: boolean };
    const display = window.matchMedia("(display-mode: standalone)");
    const detect = () => setInstalled(display.matches || platform.standalone === true);
    detect();
    setIos(
      /iPhone|iPad|iPod/.test(platform.userAgent) ||
        (platform.platform === "MacIntel" && platform.maxTouchPoints > 1),
    );
    display.addEventListener("change", detect);
    return () => display.removeEventListener("change", detect);
  }, []);

  useEffect(() => {
    if (!installed || process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator))
      return;
    let active = true;
    function status(event: MessageEvent) {
      if (event.data === "wavecard:ready") setOfflineReady(true);
    }
    async function prepare() {
      try {
        await navigator.serviceWorker.register("/wavecard-sw.js", { updateViaCache: "none" });
        const registration = await navigator.serviceWorker.ready;
        if (active) registration.active?.postMessage("wavecard:prepare");
      } catch {
        // Browsers may disable storage. The online app still works.
      }
    }
    navigator.serviceWorker.addEventListener("message", status);
    window.addEventListener("online", prepare);
    void prepare();
    return () => {
      active = false;
      navigator.serviceWorker.removeEventListener("message", status);
      window.removeEventListener("online", prepare);
    };
  }, [installed]);

  return { installed, ios, offlineReady };
}

export function HomeScreenGuide({
  installed,
  offlineReady,
  importCard,
}: {
  installed: boolean;
  offlineReady: boolean;
  importCard?: (card: Card) => void;
}) {
  const [link, setLink] = useState("");
  if (!installed)
    return (
      <>
        <h3>아이폰 홈 화면에 추가</h3>
        <p>
          Safari에서 공유 → 홈 화면에 추가를 선택하세요. 공유 버튼이 없으면 페이지 메뉴를 열어
          보세요. ‘웹 앱으로 열기’가 보이면 켜고 추가를 누르세요.
        </p>
        <p>
          기존 명함을 옮기려면 Safari의 보내기에서 링크 복사를 누르고, 홈 화면 앱에서 내 명함
          가져오기를 선택하세요. 명함첩은 별도로 저장돼요.
        </p>
      </>
    );

  const card = link ? readOwnCardLink(link, window.location.origin) : null;
  return (
    <>
      <h3>홈 화면 앱</h3>
      <p role="status">
        {offlineReady
          ? "오프라인에서도 내 명함과 QR 코드를 열 수 있어요."
          : "처음에는 인터넷에 연결한 상태로 앱을 열어 주세요."}{" "}
        사진을 올리거나 삭제하려면 인터넷 연결이 필요해요.
      </p>
      {importCard && (
        <>
          <h3>내 명함 가져오기</h3>
          <p>
            Safari에서 만든 내 명함의 링크를 복사해 여기에 붙여넣으세요. 명함첩은 옮겨지지 않아요.
          </p>
          <label className="manual">
            내 명함 링크
            <input
              type="text"
              inputMode="url"
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="none"
              value={link}
              onChange={(event) => setLink(event.target.value)}
            />
          </label>
          {link && !card && (
            <p className="error" role="alert">
              이 사이트에서 복사한 명함 링크를 확인해 주세요.
            </p>
          )}
          {card && (
            <div className="card-images">
              <BusinessCard card={card} />
              <div className="actions">
                <button type="button" className="primary" onClick={() => importCard(card)}>
                  내 명함으로 저장
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </>
  );
}
