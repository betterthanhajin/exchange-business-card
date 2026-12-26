import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Download, Share2 } from "lucide-react";
import type { Card } from "@/lib/card";
import { makeCardImage } from "@/lib/card-image";
import { BusinessCard } from "./BusinessCard";

type Preview = { file: File; url: string; shareable: boolean };

function canShareImage(file: File) {
  try {
    return !!navigator.share && !!navigator.canShare?.({ files: [file] });
  } catch {
    // A blocked sharing API must not prevent downloading the image.
    return false;
  }
}

export function CardExport({ card, ios }: { card: Card; ios: boolean }) {
  const surface = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<Preview>();
  const [failed, setFailed] = useState(false);
  const [shareError, setShareError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let closed = false;
    let url = "";
    // Wait until the parent dialog has opened and the CSS layout is measurable.
    const frame = requestAnimationFrame(async () => {
      try {
        const file = await makeCardImage(surface.current!.querySelector(".paper")!);
        if (closed) return;
        url = URL.createObjectURL(file);
        setPreview({ file, url, shareable: canShareImage(file) });
      } catch {
        if (!closed) setFailed(true);
      }
    });
    return () => {
      closed = true;
      cancelAnimationFrame(frame);
      if (url) URL.revokeObjectURL(url);
    };
  }, [card, attempt]);

  async function share() {
    if (!preview) return;
    setShareError(false);
    try {
      // Call share directly from the tap while iOS still has user activation.
      await navigator.share({ files: [preview.file] });
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) setShareError(true);
    }
  }

  return (
    <>
      <div className="export-surface" aria-hidden="true" ref={surface}>
        <BusinessCard card={{ ...card, photo: "" }} />
      </div>
      {failed ? (
        <>
          <p className="error" role="alert">
            명함 이미지를 만들지 못했어요.
          </p>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setFailed(false);
              setAttempt(attempt + 1);
            }}
          >
            다시 시도
          </button>
        </>
      ) : preview ? (
        <>
          <Image src={preview.url} alt="내 명함 이미지" width={1680} height={990} unoptimized />
          <div className="actions">
            <a
              className={preview.shareable ? "secondary" : "primary"}
              href={preview.url}
              download={preview.file.name}
            >
              <Download />
              PNG 저장
            </a>
            {preview.shareable && (
              <button type="button" className="primary" onClick={share}>
                <Share2 />
                이미지 공유
              </button>
            )}
          </div>
          {ios && (
            <p className="card-images">
              {preview.shareable
                ? "사진 앱에 저장하려면 이미지 공유에서 ‘이미지 저장’을 선택하세요."
                : "명함 이미지를 길게 눌러 사진 앱에 저장할 수 있어요."}
            </p>
          )}
          {card.photo && <p>첨부한 종이 명함 사진과 링크는 이미지에 포함되지 않아요.</p>}
          {shareError && (
            <p className="error" role="alert">
              공유하지 못했어요. PNG로 저장해 주세요.
            </p>
          )}
        </>
      ) : (
        <p role="status">명함 이미지를 만들고 있어요.</p>
      )}
    </>
  );
}
