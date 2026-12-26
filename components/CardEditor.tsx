import { FormEvent, useState } from "react";
import { blank, Card, example, limits, parseCard, encodeCard } from "@/lib/card";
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
  save,
  photosEnabled,
  clear,
}: {
  card: Card;
  save: (next: Card) => void;
  photosEnabled: boolean;
  clear?: () => void;
}) {
  const [draft, setDraft] = useState(card);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState<File | null>(null);
  const [reset, setReset] = useState(false);

  async function upload(file: File) {
    if (file.size > 4 * 1024 * 1024) return setError("4MB 이하의 이미지를 선택해 주세요.");
    setError("");
    setUploading(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/image-upload", { method: "POST", body });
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
    if (pending || uploading)
      return setError("선택한 사진을 공개 업로드하거나 선택을 취소해 주세요.");
    if (!draft.name.trim()) return setError("이름을 입력해 주세요.");
    if (![draft.phone, draft.email, draft.web, draft.photo].some((v) => v.trim()))
      return setError("연락처를 한 가지 이상 입력해 주세요.");
    const next = parseCard(draft);
    if (!next || encodeCard(next).length > 1600)
      return setError("전화번호, 이메일과 웹사이트 주소가 올바른지 확인해 주세요.");
    save(next);
  }

  return (
    <form onSubmit={submit}>
      <div className="toolbar">
        <Palette value={draft.theme} onChange={(theme) => setDraft({ ...draft, theme })} />
        <button
          type="button"
          className="text-button"
          disabled={uploading}
          onClick={() => {
            setPending(null);
            setDraft({ ...blank, theme: draft.theme, design: draft.design });
            setError("");
            setReset(false);
          }}
        >
          새로 작성
        </button>
      </div>
      <DesignPicker card={draft} onChange={(design) => setDraft({ ...draft, design })} />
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
            공개 업로드를 누르면 누구나 링크로 사진을 볼 수 있어요. 첨부를 해제해도 사진은 저장소에
            남아요.
          </p>
          {!pending ? (
            <input
              type="file"
              aria-label="명함 사진 선택"
              accept="image/png,image/jpeg,image/webp"
              disabled={uploading}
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
                  disabled={uploading}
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
                  disabled={uploading}
                  onClick={() => void upload(pending)}
                >
                  공개 업로드
                </button>
              </div>
            </>
          )}
        </details>
      )}
      {draft.photo && (
        <button
          type="button"
          className="text-button"
          onClick={() => setDraft({ ...draft, photo: "" })}
        >
          첨부 해제
        </button>
      )}
      <p className={error ? "error" : ""} role="status">
        {error || "이름과 연락처 한 가지를 입력하세요. 이 브라우저에 저장돼요."}
      </p>
      <button type="submit" className="primary" disabled={uploading || Boolean(pending)}>
        {uploading ? "사진 업로드 중" : "저장하기"}
      </button>
      {clear && (
        <button
          type="button"
          className="text-button danger"
          onClick={() => (reset ? clear() : setReset(true))}
        >
          {reset ? "내 명함을 지우고 예시로 돌아가기" : "내 명함 삭제"}
        </button>
      )}
    </form>
  );
}
