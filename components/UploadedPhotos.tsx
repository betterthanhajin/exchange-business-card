import { useEffect, useState } from "react";
import type { Card } from "@/lib/card";

type Photo = { id: string; url: string; createdAt: number };

export function UploadedPhotos({
  attached,
  card,
  busy,
  deleting,
  setDeleting,
  onDeleted,
}: {
  attached: string;
  card: Card;
  busy: boolean;
  deleting: boolean;
  setDeleting: (value: boolean) => void;
  onDeleted: (url: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [confirm, setConfirm] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const { signal } = controller;
    setPhotos(null);
    setConfirm("");
    fetch("/api/image-upload", {
      headers: { "X-Wavecard-Upload": "1" },
      mode: "same-origin",
      cache: "no-store",
      signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (!signal.aborted) setPhotos(data.photos);
      })
      .catch(() => {
        if (!signal.aborted) setNotice("목록을 불러오지 못했어요. 닫았다가 다시 열어 주세요.");
      });
    return () => controller.abort();
  }, [open, attached]);

  async function remove(photo: Photo) {
    setDeleting(true);
    setNotice("");
    try {
      const response = await fetch("/api/image-upload", {
        method: "DELETE",
        headers: { "X-Wavecard-Upload": "1", "X-Wavecard-Photo": photo.id },
        mode: "same-origin",
        referrerPolicy: "same-origin",
        redirect: "error",
      });
      if (response.status === 429) {
        const wait = Number(response.headers.get("retry-after")) || 60;
        return setNotice(`삭제 요청이 많아요. ${wait}초 후에 다시 시도해 주세요.`);
      }
      if (response.status === 403)
        return setNotice(
          "삭제 권한을 확인하지 못했어요. 사진을 올린 브라우저에서 다시 시도해 주세요.",
        );
      if (!response.ok || !(await response.json()).success) throw new Error();
      setPhotos((items) => items?.filter((item) => item.id !== photo.id) ?? null);
      setConfirm("");
      setNotice("서버에서 사진을 삭제했어요.");
      onDeleted(photo.url);
    } catch {
      setNotice("삭제를 확인하지 못했어요. 목록을 다시 열어 확인해 주세요.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <details
      className="upload"
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
        setNotice("");
      }}
    >
      <summary>올린 사진 관리</summary>
      <p>이 브라우저에서 올린 사진만 삭제할 수 있어요. 쿠키를 지우면 삭제 권한도 사라져요.</p>
      {photos === null && !notice && <p>목록을 불러오고 있어요.</p>}
      {photos && attached && !photos.some((photo) => photo.url === attached) ? (
        <p>
          지금 첨부한 사진의 삭제 권한이 없어요. 이 기능이 생기기 전에 올린 사진은 첨부만 해제할 수
          있어요.
        </p>
      ) : (
        photos?.length === 0 && <p>이 브라우저에서 삭제할 수 있는 사진이 없어요.</p>
      )}
      {photos?.map((photo) => (
        <div key={photo.id}>
          <div className="toolbar">
            <a className="text-button" href={photo.url} target="_blank" rel="noreferrer">
              {photo.url === attached ? "첨부 사진 보기" : "사진 보기"}
              {" · "}
              {new Date(photo.createdAt).toLocaleString("ko-KR", {
                month: "numeric",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
              })}
            </a>
            {confirm !== photo.id && (
              <button
                type="button"
                className="text-button danger"
                disabled={busy}
                onClick={() => {
                  setNotice("");
                  setConfirm(photo.id);
                }}
              >
                서버에서 삭제
              </button>
            )}
          </div>
          {confirm === photo.id && (
            <>
              <p>
                서버에서 사진을 영구 삭제할까요? 이 사진을 쓰는 모든 명함과 이미 공유한 링크에서
                사진을 볼 수 없게 돼요. 내려받거나 브라우저에 임시 저장한 사진은 남을 수 있어요.
              </p>
              {photo.url === card.photo && !card.phone && !card.email && !card.web && (
                <p>
                  다른 연락처가 없어 내 명함은 임시 저장돼요. 연락처를 추가하면 다시 공유할 수
                  있어요.
                </p>
              )}
              <div className="actions">
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => {
                    setNotice("");
                    setConfirm("");
                  }}
                >
                  취소
                </button>
                <button
                  type="button"
                  className="text-button danger"
                  disabled={busy}
                  onClick={() => void remove(photo)}
                >
                  {deleting ? "삭제 중" : "영구 삭제"}
                </button>
              </div>
            </>
          )}
        </div>
      ))}
      {notice && <p role="status">{notice}</p>}
    </details>
  );
}
