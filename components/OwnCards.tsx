import { useEffect, useRef, useState } from "react";
import { Copy, Plus } from "lucide-react";
import {
  chooseOwnCard,
  emptyOwnCards,
  isDraft,
  OWN_CARDS,
  readOwnCards,
  writeOwnCards,
  type OwnCards,
} from "@/lib/own-cards";

export function useOwnCards(notify: (message: string) => void) {
  const [list, setList] = useState(emptyOwnCards);
  const latest = useRef(emptyOwnCards);
  const temporary = useRef(false);

  function show(next: OwnCards) {
    latest.current = next;
    setList(next);
  }

  useEffect(() => {
    function restore(event?: StorageEvent) {
      if (temporary.current || (event?.key && event.key !== OWN_CARDS)) return;
      try {
        const saved = readOwnCards(localStorage);
        // Do not replace a QR being shown in this tab just because a second tab switched cards.
        show(event ? chooseOwnCard(saved, latest.current.activeId) : saved);
      } catch {
        temporary.current = true;
        notify("저장한 내 명함을 읽지 못했어요. 새 명함은 이 탭에서만 사용할 수 있어요.");
      }
    }
    restore();
    window.addEventListener("storage", restore);
    return () => window.removeEventListener("storage", restore);
  }, [notify]);

  function commit(change: (previous: OwnCards) => OwnCards) {
    let source = latest.current;
    if (!temporary.current) {
      try {
        source = readOwnCards(localStorage);
      } catch {
        // Never overwrite unreadable storage with an empty or stale collection.
        temporary.current = true;
      }
    }
    let next: OwnCards;
    try {
      next = change(source);
    } catch {
      show(source);
      notify("다른 탭에서 명함이 바뀌었어요. 내용을 확인한 뒤 다시 편집해 주세요.");
      return false;
    }
    if (!temporary.current && next !== source) {
      try {
        writeOwnCards(localStorage, next);
      } catch {
        temporary.current = true;
      }
    }
    show(next);
    return true;
  }
  return { list, commit, temporary: temporary.current };
}

export function OwnCardPicker({
  list,
  choose,
  duplicate,
  add,
}: {
  list: OwnCards;
  choose: (id: string) => void;
  duplicate: () => void;
  add: () => void;
}) {
  return (
    <div className="toolbar own-cards">
      <select
        aria-label="보낼 명함"
        className="edit"
        value={list.activeId}
        onChange={(event) => choose(event.target.value)}
      >
        {list.items.map(({ id, card, label }, index) => (
          <option key={id} value={id}>
            {isDraft(card) ? "임시 저장 · " : ""}
            {index + 1}. {label || card.company || card.name}
            {label || card.company ? " · " + card.name : ""}
          </option>
        ))}
      </select>
      <button type="button" className="text-button" aria-label="명함 복제" onClick={duplicate}>
        <Copy size={16} />
        복제
      </button>
      <button type="button" className="text-button" onClick={add}>
        <Plus size={16} />
        명함 추가
      </button>
    </div>
  );
}
