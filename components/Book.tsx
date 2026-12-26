import { useState } from "react";
import { ArrowDownLeft, ContactRound, Search, Star } from "lucide-react";
import { encodeCard } from "@/lib/card";
import { changeFolder, filterCards, FOLDER_LIMIT, type BookCard, type BookState } from "@/lib/book";
import { BusinessCard } from "./BusinessCard";
import { BookBackup } from "./BookBackup";
import { Modal } from "./Modal";

type Save = (book: BookState) => boolean;
export type BookDialog = "backup" | "folders" | null;

function Folders({
  book,
  save,
  target,
  changed,
}: {
  book: BookState;
  save: Save;
  target: BookCard | null;
  changed: (from: string | null, to: string | null) => void;
}) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const counts = new Map<string, number>();
  for (const { folder } of book.cards)
    if (folder) counts.set(folder, (counts.get(folder) ?? 0) + 1);
  function reset() {
    setRenaming(null);
    setRemoving(null);
    setName("");
    setError("");
  }
  function apply(from: string | null, to: string | null) {
    try {
      const next = changeFolder(book, from, to);
      if (target && to) {
        if (!book.cards.includes(target))
          return setError("명함이 바뀌었어요. 창을 닫고 다시 시도해 주세요.");
        next.cards = next.cards.map((card) => (card === target ? { ...card, folder: to } : card));
      }
      if (!save(next))
        return setError("저장하지 못했어요. 다른 탭의 변경 사항과 저장 공간을 확인하세요.");
      reset();
      changed(from, to);
    } catch (e) {
      setError(e instanceof Error ? e.message : "폴더 이름을 확인해 주세요.");
    }
  }
  return (
    <div className="guide">
      {target && <p>{target.name}님의 명함을 새 폴더로 옮겨요.</p>}
      {removing !== null ? (
        <>
          <h3 style={{ overflowWrap: "anywhere" }}>‘{removing}’ 폴더를 삭제할까요?</h3>
          <p>폴더 안의 명함은 미분류로 옮겨요. 즐겨찾기는 그대로 남아요.</p>
          <div className="actions">
            <button className="secondary" onClick={reset}>
              취소
            </button>
            <button className="primary" onClick={() => apply(removing, null)}>
              폴더만 삭제
            </button>
          </div>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            apply(renaming, name.trim().normalize("NFC"));
          }}
        >
          <label className="manual">
            {renaming ? "바꿀 폴더 이름" : "새 폴더 이름"}
            <input
              aria-label="폴더 이름"
              value={name}
              placeholder="예: 업무, 친구"
              maxLength={FOLDER_LIMIT}
              autoComplete="off"
              required
              onChange={(e) => {
                setName(e.target.value);
                setError("");
              }}
            />
          </label>
          <div className="actions">
            {renaming && (
              <button type="button" className="secondary" onClick={reset}>
                취소
              </button>
            )}
            <button className="primary" type="submit">
              {renaming ? "이름 저장" : "만들기"}
            </button>
          </div>
        </form>
      )}
      {error && (
        <p className="error card-images" role="alert">
          {error}
        </p>
      )}
      {!target && !renaming && !removing && book.folders.length > 0 && (
        <>
          <h3>내 폴더</h3>
          {book.folders.map((folder) => (
            <div className="toolbar folder-row" key={folder}>
              <span>
                {folder} · {counts.get(folder) ?? 0}장
              </span>
              <button
                className="text-button"
                aria-label={folder + " 이름 변경"}
                onClick={() => {
                  reset();
                  setRenaming(folder);
                  setName(folder);
                }}
              >
                이름 변경
              </button>
              <button
                className="text-button danger"
                aria-label={folder + " 삭제"}
                onClick={() => {
                  reset();
                  setRemoving(folder);
                }}
              >
                삭제
              </button>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

export function Book({
  book,
  open,
  receive,
  dialog,
  setDialog,
  save,
  restored,
}: {
  book: BookState;
  open: (card: BookCard) => void;
  receive: () => void;
  dialog: BookDialog;
  setDialog: (dialog: BookDialog) => void;
  save: Save;
  restored: (added: number) => void;
}) {
  const { cards, folders } = book;
  const [query, setQuery] = useState("");
  const [favorites, setFavorites] = useState(false);
  const [folder, setFolder] = useState<string | null>(null);
  const [target, setTarget] = useState<BookCard | null>(null);
  const selected = folder && !folders.includes(folder) ? null : folder;
  const matches = filterCards(cards, query, selected, favorites);
  function reset() {
    setFavorites(false);
    setFolder(null);
    setQuery("");
  }
  function manage(card: BookCard | null) {
    setTarget(card);
    setDialog("folders");
  }
  function mark(card: BookCard, patch: Partial<Pick<BookCard, "favorite" | "folder">>) {
    save({ ...book, cards: cards.map((item) => (item === card ? { ...item, ...patch } : item)) });
  }
  return (
    <section className="book">
      <div className="toolbar">
        <h1>
          명함첩 <small>{cards.length}</small>
        </h1>
        <div className="toolbar">
          <button type="button" className="text-button" onClick={() => setDialog("backup")}>
            백업·복원
          </button>
          <button className="secondary" onClick={receive}>
            <ArrowDownLeft />
            명함 받기
          </button>
        </div>
      </div>
      {book.damaged && (
        <p className="error" role="alert">
          명함첩 일부를 읽지 못해 변경 사항을 저장할 수 없어요. 읽을 수 있는 명함을 먼저 백업하세요.
        </p>
      )}
      {dialog === "backup" && (
        <Modal title="명함첩 백업·복원" close={() => setDialog(null)}>
          <BookBackup
            cards={cards}
            restored={(added) => {
              reset();
              restored(added);
            }}
          />
        </Modal>
      )}
      {dialog === "folders" && (
        <Modal title={target ? "새 폴더 만들기" : "폴더 관리"} close={() => setDialog(null)}>
          <Folders
            book={book}
            save={save}
            target={target}
            changed={(from, to) => {
              if (target) {
                setDialog(null);
                if (selected !== null) setFolder(to);
              } else if (from && selected === from) setFolder(to);
            }}
          />
        </Modal>
      )}
      <div className="toolbar own-cards">
        <button
          className="edit"
          aria-label="즐겨찾기만 보기"
          aria-pressed={favorites}
          onClick={() => setFavorites(!favorites)}
        >
          <Star fill={favorites ? "currentColor" : "none"} />
          즐겨찾기
        </button>
        <select
          aria-label="폴더 필터"
          className="edit"
          value={selected === null ? "all" : "f:" + selected}
          onChange={(e) => setFolder(e.target.value === "all" ? null : e.target.value.slice(2))}
        >
          <option value="all">전체 폴더</option>
          <option value="f:">미분류</option>
          {folders.map((f) => (
            <option value={"f:" + f} key={f}>
              {f}
            </option>
          ))}
        </select>
        <button type="button" className="text-button" onClick={() => manage(null)}>
          폴더 관리
        </button>
      </div>
      {cards.length === 0 ? (
        <div className="empty">
          <ContactRound size={48} />
          <h2>아직 받은 명함이 없어요</h2>
          <p>명함을 받은 뒤 ‘명함첩에 저장’을 눌러 보세요.</p>
        </div>
      ) : (
        <>
          <label className="search">
            <Search size={19} />
            <input
              type="search"
              aria-label="명함 검색"
              placeholder="이름, 회사, 연락처 검색"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="grid">
            {matches.map((c) => (
              <div key={encodeCard(c)} className="book-item">
                <button className="book-card" onClick={() => open(c)}>
                  <BusinessCard card={c} />
                </button>
                <div className="toolbar own-cards">
                  <button
                    className="text-button"
                    aria-label={c.name + " 즐겨찾기"}
                    aria-pressed={!!c.favorite}
                    onClick={() => mark(c, { favorite: !c.favorite })}
                  >
                    <Star size={18} fill={c.favorite ? "currentColor" : "none"} />
                    즐겨찾기
                  </button>
                  <select
                    className="edit"
                    aria-label={c.name + " 폴더"}
                    value={"f:" + (c.folder ?? "")}
                    onChange={(e) =>
                      e.target.value === "create"
                        ? manage(c)
                        : mark(c, { folder: e.target.value.slice(2) || undefined })
                    }
                  >
                    <option value="f:">미분류</option>
                    {folders.map((f) => (
                      <option key={f} value={"f:" + f}>
                        {f}
                      </option>
                    ))}
                    <option value="create">새 폴더 만들기</option>
                  </select>
                </div>
              </div>
            ))}
          </div>
          {!matches.length && (
            <div className="toolbar">
              <p>일치하는 명함이 없어요.</p>
              <button className="text-button" onClick={reset}>
                필터 초기화
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
