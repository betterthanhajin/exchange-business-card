import { FormEvent, useState } from "react";
import { blank, Card, example, limits, parseCard, encodeCard } from "@/lib/card";
import { MAX_PAYLOAD_SIZE, type MediaSlot } from "@/lib/card-media";
import { LABEL_LIMIT } from "@/lib/own-cards";
import { prepareThumbnail } from "@/lib/prepare-thumbnail";
import { UploadedPhotos } from "./UploadedPhotos";
import { CardImages } from "./CardImages";
import { DesignPicker, Palette } from "./BusinessCard";

const inputs = [
  ["name", "이름", "text", "name"],
  ["company", "회사", "text", "organization"],
  ["role", "직무", "text", "organization-title"],
  ["phone", "전화번호", "tel", "tel"],
  ["email", "이메일", "email", "email"],
  ["web", "웹사이트", "text", "url"],
] as const;

export function CardEditor({
  card,
  initialLabel,
  duplicating,
  save,
  photosEnabled,
  onPhotoDeleted,
  clear,
}: {
  card: Card;
  initialLabel: string;
  duplicating: boolean;
  save: (next: Card, label: string) => boolean;
  photosEnabled: boolean;
  onPhotoDeleted: (url: string) => void;
  clear?: () => void;
}) {
  const [draft, setDraft] = useState(card);
  const [label, setLabel] = useState(initialLabel);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState<File | null>(null);
  const [reset, setReset] = useState(false);

  const [processing, setProcessing] = useState<MediaSlot | null>(null);
  const [deleting, setDeleting] = useState(false);
  const busy = uploading || deleting || processing !== null;

  async function changeImage(slot: MediaSlot, file?: File) {
    setError("");
    if (!file) {
      setDraft((current) => ({ ...current, [slot]: undefined }));
      return;
    }
    if (file.size > 12 * 1024 * 1024) return setError("12MB 이하의 사진을 선택해 주세요.");
    if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type))
      return setError("JPG, PNG, WebP 사진을 선택해 주세요.");
    setProcessing(slot);
    try {
      const image = await prepareThumbnail(file, slot);
      setDraft((current) => ({ ...current, [slot]: image }));
    } catch {
      setError("이미지를 읽을 수 없어요. JPG, PNG 또는 WebP로 다시 선택해 주세요.");
    } finally {
      setProcessing(null);
    }
  }

  async function upload(file: File) {
    if (file.size > 4 * 1024 * 1024) return setError("4MB 이하의 이미지를 선택해 주세요.");
    if (!navigator.cookieEnabled)
      return setError("사진을 나중에 삭제할 수 있도록 브라우저에서 쿠키를 허용해 주세요.");
    setError("");
    setUploading(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/image-upload", {
        method: "POST",
        headers: { "X-Wavecard-Upload": "1" },
        mode: "same-origin",
        referrerPolicy: "same-origin",
        redirect: "error",
        body,
      });
      if (res.status === 409)
        return setError("올린 사진 관리에서 이전 사진을 삭제한 뒤 다시 올려 주세요.");
      if (res.status === 429) {
        const seconds = Number(res.headers.get("retry-after")) || 60;
        return setError(`업로드 요청이 많아요. ${seconds}초 후에 다시 시도해 주세요.`);
      }
      if (res.status === 403)
        return setError("브라우저를 확인할 수 없어요. 페이지를 새로고침하고 다시 시도해 주세요.");
      if (res.status === 503)
        return setError("지금은 사진을 올릴 수 없어요. 잠시 후 다시 시도해 주세요.");
      if (res.status === 415)
        return setError("움직이지 않는 JPG, PNG, WebP 이미지 한 장을 선택해 주세요.");
      if (!res.ok) throw new Error();
      const { url } = await res.json();
      setDraft((d) => ({ ...d, photo: url }));
      setPending(null);
    } catch {
      setError("업로드하지 못했어요. 사진 형식과 저장소 설정을 확인해 주세요.");
    } finally {
      setUploading(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (processing || deleting) return;
    if (pending || uploading)
      return setError("선택한 사진을 공개 업로드하거나 선택을 취소해 주세요.");
    if (!draft.name.trim()) return setError("이름을 입력해 주세요.");
    if (![draft.phone, draft.email, draft.web, draft.photo].some((v) => v.trim()))
      return setError("연락처를 한 가지 이상 입력해 주세요.");
    const next = parseCard(draft);
    if (!next) return setError("전화번호, 이메일과 웹사이트 주소가 올바른지 확인해 주세요.");
    if (encodeCard(next).length > MAX_PAYLOAD_SIZE)
      return setError(
        "명함에 담을 내용이 너무 많아요. 긴 링크를 줄이거나 이미지 하나를 빼 주세요.",
      );
    if (!save(next, label)) {
      setError("다른 탭에서 이 명함이 바뀌었어요. 필요한 내용을 복사한 뒤 다시 열어 주세요.");
    }
  }

  return (
    <form onSubmit={submit}>
      <div className="toolbar">
        <Palette value={draft.theme} onChange={(theme) => setDraft({ ...draft, theme })} />
        {!clear && !duplicating && (
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => {
              setLabel("");
              setPending(null);
              setDraft({ ...blank, theme: draft.theme, design: draft.design });
              setError("");
              setReset(false);
            }}
          >
            새로 작성
          </button>
        )}
      </div>
      <DesignPicker card={draft} onChange={(design) => setDraft({ ...draft, design })} />
      <CardImages card={draft} busy={busy} pending={processing} change={changeImage} />
      <label className="manual">
        명함 구분 (나만 보기)
        <input
          aria-label="명함 구분"
          type="text"
          autoComplete="off"
          maxLength={LABEL_LIMIT}
          placeholder="개인용, 업무용 등 (선택)"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
      </label>
      <div className="fields">
        {inputs.map(([key, label, type, auto]) => (
          <label key={key}>
            {label}
            <input
              type={type}
              required={key === "name"}
              placeholder={example[key]}
              autoComplete={auto}
              maxLength={limits[key]}
              value={draft[key]}
              onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
            />
          </label>
        ))}
      </div>
      {photosEnabled && (
        <details className="upload">
          <summary>명함 사진 첨부</summary>
          <p>
            링크가 있으면 누구나 사진을 볼 수 있어요. 첨부 해제 후에도 서버에 남아요. 올린 사진
            관리에서 1년간 삭제할 수 있어요. 쿠키를 지우면 삭제할 수 없어요.
          </p>
          {!pending ? (
            <input
              type="file"
              aria-label="명함 사진 선택"
              accept="image/png,image/jpeg,image/webp"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  setPending(file);
                  setError("");
                }
              }}
            />
          ) : (
            <>
              <p style={{ overflowWrap: "anywhere" }}>{pending.name}</p>
              <div className="actions">
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => {
                    setPending(null);
                    setError("");
                  }}
                >
                  선택 취소
                </button>
                <button
                  type="button"
                  className="primary"
                  disabled={busy}
                  onClick={() => void upload(pending)}
                >
                  공개 업로드
                </button>
              </div>
            </>
          )}
        </details>
      )}
      {duplicating && draft.photo && draft.photo === card.photo && (
        <p>원본과 같은 명함 사진 링크를 써요. 여기서 첨부를 해제해도 원본에는 사진이 남아요.</p>
      )}
      {draft.photo && (
        <button
          type="button"
          className="text-button"
          disabled={busy}
          onClick={() => setDraft({ ...draft, photo: "" })}
        >
          첨부 해제
        </button>
      )}
      {photosEnabled && !duplicating && (
        <UploadedPhotos
          attached={draft.photo}
          card={card}
          busy={busy}
          deleting={deleting}
          setDeleting={setDeleting}
          onDeleted={(url) => {
            setError("");
            setDraft((current) => (current.photo === url ? { ...current, photo: "" } : current));
            onPhotoDeleted(url);
          }}
        />
      )}
      <p className={error ? "error" : ""} role="status">
        {error ||
          (duplicating
            ? "새 명함을 저장해도 원본은 그대로 남아요."
            : "이름과 연락처 한 가지를 입력하세요. 이 브라우저에 저장돼요.")}
      </p>
      <button type="submit" className="primary" disabled={busy || Boolean(pending)}>
        {uploading
          ? "사진 업로드 중"
          : processing
            ? "이미지 처리 중"
            : duplicating
              ? "새 명함으로 저장"
              : "저장하기"}
      </button>
      {clear && reset && <p>이 명함을 삭제할까요? 다른 명함과 서버에 올린 사진은 그대로 남아요.</p>}
      {clear && (
        <button
          type="button"
          className="text-button danger"
          disabled={busy}
          onClick={() => (reset ? clear() : setReset(true))}
        >
          {reset ? "이 명함만 삭제" : "내 명함 삭제"}
        </button>
      )}
    </form>
  );
}
