import { ImagePlus, X } from "lucide-react";
import type { Card } from "@/lib/card";
import type { MediaSlot } from "@/lib/card-media";
import { BusinessCard } from "./BusinessCard";

const labels = { logo: "로고", portrait: "프로필 사진" } as const;

export function CardImages({
  card,
  busy,
  pending,
  change,
}: {
  card: Card;
  busy: boolean;
  pending: MediaSlot | null;
  change: (slot: MediaSlot, file?: File) => void;
}) {
  return (
    <div className="card-images">
      {(card.logo || card.portrait) && (
        <div className="image-preview" aria-label="명함 미리보기">
          <BusinessCard card={card} />
        </div>
      )}
      <div className="image-fields">
        {(["logo", "portrait"] as const).map((slot) => (
          <div key={slot}>
            <label className="secondary">
              <ImagePlus />
              {pending === slot ? "처리 중" : labels[slot]}
              <input
                type="file"
                aria-label={labels[slot] + " 선택"}
                disabled={busy}
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) change(slot, file);
                }}
              />
            </label>
            {card[slot] && (
              <button
                type="button"
                className="close"
                aria-label={labels[slot] + " 삭제"}
                disabled={busy}
                onClick={() => change(slot)}
              >
                <X size={16} />
              </button>
            )}
          </div>
        ))}
      </div>
      <small>
        로고는 전체를, 프로필 사진은 가운데를 담아요. 작은 이미지가 명함과 함께 공유돼요.
      </small>
    </div>
  );
}
