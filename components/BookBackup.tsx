import { useRef, useState } from "react";
import { Download, FolderOpen } from "lucide-react";
import { vCard, type Card } from "@/lib/card";
import {
  encodeBackup,
  MAX_BACKUP_BYTES,
  MAX_BACKUP_CARDS,
  mergeBook,
  parseBackup,
  restoreBook,
} from "@/lib/book";

function download(content: string, type: string, name: string) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob([content], { type }));
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    // Give Safari time to start reading the file before releasing its URL.
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}

export function BookBackup({
  cards,
  restored,
}: {
  cards: Card[];
  restored: (cards: Card[], added: number) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [incoming, setIncoming] = useState<Card[]>([]);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const preview = incoming.length ? mergeBook(cards, incoming) : null;
  const batches = Math.ceil(cards.length / MAX_BACKUP_CARDS);

  async function load(file: File) {
    setIncoming([]);
    setError("");
    if (file.size > MAX_BACKUP_BYTES)
      return setError("8MB 이하의 Wavecard 백업 파일을 선택해 주세요.");
    setReading(true);
    try {
      setIncoming(parseBackup(await file.text()));
    } catch {
      setError("파일을 읽을 수 없어요. Wavecard에서 저장한 백업 파일(.json)을 선택해 주세요.");
    } finally {
      setReading(false);
    }
  }

  function restore() {
    try {
      const result = restoreBook(localStorage, incoming);
      restored(result.cards, result.added);
    } catch {
      setError(
        "복원하지 못했어요. 기존 명함은 그대로예요. 브라우저 저장 공간을 확인한 뒤 다시 시도해 주세요.",
      );
    }
  }

  return (
    <div className="guide">
      {cards.length > 0 && (
        <>
          <h3>받은 명함 {cards.length}장 저장</h3>
          <p>
            백업 파일에는 디자인과 사진 링크도 담겨요. 주소록용 파일은 휴대폰 연락처 앱에서 열 수
            있어요.
          </p>
          <p className="card-images">
            두 파일 모두 암호화되지 않아요. 연락처가 담겨 있으니 안전한 곳에 보관하세요.
          </p>
          {batches > 1 && <p>명함이 많아 파일을 나눴어요. 각 파일을 모두 저장해 주세요.</p>}
          {Array.from({ length: batches }, (_, i) => (
            <div key={i} className="actions">
              <button
                type="button"
                className="primary"
                onClick={() => {
                  const part = cards.slice(i * MAX_BACKUP_CARDS, (i + 1) * MAX_BACKUP_CARDS);
                  download(
                    encodeBackup(part),
                    "application/json",
                    "wavecard-book" + (batches > 1 ? "-" + (i + 1) : "") + ".json",
                  );
                }}
              >
                <Download /> 백업 파일 저장{batches > 1 ? " " + (i + 1) : ""}
              </button>
              {i === 0 && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() =>
                    download(
                      cards.map(vCard).join(""),
                      "text/vcard;charset=utf-8",
                      "wavecard-contacts.vcf",
                    )
                  }
                >
                  주소록용 저장
                </button>
              )}
            </div>
          ))}
        </>
      )}
      <h3>백업 파일 복원</h3>
      <p>Wavecard 백업 파일(.json)을 선택하세요. 기존 명함은 그대로 두고 새 명함만 추가해요.</p>
      <input
        hidden
        ref={input}
        type="file"
        accept=".json,application/json"
        aria-label="백업 파일 선택"
        disabled={reading}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void load(file);
        }}
      />
      <div className="actions">
        <button
          type="button"
          className="secondary"
          disabled={reading}
          onClick={() => input.current?.click()}
        >
          <FolderOpen /> {reading ? "파일 확인 중" : "백업 파일 선택"}
        </button>
      </div>
      {preview && (
        <>
          <div role="status">
            <h3>
              새 명함 {preview.added}장 · 중복 {preview.skipped}장
            </h3>
            {preview.added === 0 ? (
              <p>모두 명함첩에 있는 명함이에요.</p>
            ) : (
              <p style={{ overflowWrap: "anywhere" }}>
                {preview.cards
                  .slice(0, Math.min(3, preview.added))
                  .map((card) => card.name)
                  .join(", ")}
                {preview.added > 3 ? " 외 " + (preview.added - 3) + "장" : ""}
              </p>
            )}
          </div>
          {preview.added > 0 && (
            <div className="actions">
              <button type="button" className="primary" onClick={restore}>
                {preview.added}장 복원하기
              </button>
            </div>
          )}
        </>
      )}
      {error && (
        <p className="error card-images" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
