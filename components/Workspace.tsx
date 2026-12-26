"use client";

import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BookUser,
  Check,
  CircleHelp,
  ContactRound,
  Download,
  ExternalLink,
  LockKeyhole,
  Pencil,
  RotateCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { blank, Card, colors, decodeCard, encodeCard, example, vCard } from "@/lib/card";
import { BusinessCard, DesignPicker, Mark, Palette } from "./BusinessCard";
import { Exchange, QR, PrintableQR } from "./Exchange";
import { MAX_PAYLOAD_SIZE } from "@/lib/card-media";
import { HomeScreenGuide, useHomeScreen } from "./HomeScreen";
import { CardExport } from "./CardExport";
import { CardEditor } from "./CardEditor";
import { OwnCardPicker, useOwnCards } from "./OwnCards";
import {
  chooseOwnCard,
  copyLabel,
  currentCard,
  deleteOwnCard,
  detachPhoto,
  duplicateOwnCard,
  importOwnCard,
  isDraft,
  saveOwnCard,
  type OwnCard,
} from "@/lib/own-cards";
import { BOOK } from "@/lib/book";
import { BookBackup } from "./BookBackup";

const pages = [
  ["send", "보내기", ArrowUpRight],
  ["receive", "받기", ArrowDownLeft],
  ["book", "명함첩", BookUser],
] as const;
type Page = (typeof pages)[number][0];
type EditorMode = "edit" | "add" | "duplicate";
type Overlay = EditorMode | "backup" | "export" | "qr" | "help" | "contact" | "invalid" | null;

function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="modal-body">
        <div className="toolbar">
          <h2>{title}</h2>
          <button className="close" aria-label="닫기" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

function Contact({ card, saved, change }: { card: Card; saved: boolean; change: () => void }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <BusinessCard card={card} />
      <div className="details-list">
        {card.phone && <a href={"tel:" + card.phone}>{card.phone}</a>}
        {card.email && (
          <a href={"mailto:" + encodeURIComponent(card.email).replace("%40", "@")}>{card.email}</a>
        )}
        {card.web && (
          <a href={card.web} target="_blank" rel="noreferrer">
            {card.web}
            <ExternalLink size={14} />
          </a>
        )}
        {card.photo && (
          <a href={card.photo} target="_blank" rel="noreferrer">
            사진 보기 ({new URL(card.photo).hostname})<ExternalLink size={14} />
          </a>
        )}
      </div>
      <div className="actions">
        {!saved && (
          <button className="primary" onClick={change}>
            <BookUser />
            명함첩에 저장
          </button>
        )}
        <a
          className={saved ? "primary" : "secondary"}
          href={"data:text/vcard;charset=utf-8," + encodeURIComponent(vCard(card))}
          download={card.name + ".vcf"}
        >
          <Download />
          연락처 저장
        </a>
      </div>
      {saved && (
        <button
          className="text-button danger"
          onClick={() => (confirm ? change() : setConfirm(true))}
        >
          <Trash2 size={16} />
          {confirm ? "삭제하기" : "명함 삭제"}
        </button>
      )}
    </>
  );
}

function Book({
  cards,
  open,
  receive,
  backupOpen,
  setBackupOpen,
  restored,
}: {
  cards: Card[];
  open: (card: Card) => void;
  receive: () => void;
  backupOpen: boolean;
  setBackupOpen: (open: boolean) => void;
  restored: (next: Card[], added: number) => void;
}) {
  const [query, setQuery] = useState("");
  const matches = cards.filter((c) =>
    [c.name, c.role, c.company, c.email, c.phone]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <section className="book">
      <div className="toolbar">
        <h1>
          명함첩 <small>{cards.length}</small>
        </h1>
        <div className="toolbar">
          <button type="button" className="text-button" onClick={() => setBackupOpen(true)}>
            백업·복원
          </button>
          <button className="secondary" onClick={receive}>
            <ArrowDownLeft />
            명함 받기
          </button>
        </div>
      </div>
      {backupOpen && (
        <Modal title="명함첩 백업·복원" close={() => setBackupOpen(false)}>
          <BookBackup
            cards={cards}
            restored={(next, added) => {
              setQuery("");
              restored(next, added);
            }}
          />
        </Modal>
      )}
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
              <button key={encodeCard(c)} onClick={() => open(c)}>
                <BusinessCard card={c} />
              </button>
            ))}
          </div>
          {!matches.length && <p>일치하는 명함이 없어요.</p>}
        </>
      )}
    </section>
  );
}

export default function Workspace({ photosEnabled }: { photosEnabled: boolean }) {
  const [page, setPage] = useState<Page>("send");
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [origin, setOrigin] = useState("");
  const duplicating = overlay === "duplicate";
  const [editing, setEditing] = useState<OwnCard | null>(null);
  const [sample, setSample] = useState(example);
  const [cards, setCards] = useState<Card[]>([]);
  const [selected, setSelected] = useState<Card | null>(null);
  const [pending, setPending] = useState("");
  const [flipped, setFlipped] = useState(false);
  const [notice, setNotice] = useState("");
  const { installed, ios, offlineReady } = useHomeScreen();
  const { list, commit, temporary } = useOwnCards(setNotice);
  const active = currentCard(list);
  const canImport = installed && !active;
  const me = active?.card ?? sample;
  const incomplete = isDraft(me);
  const payload = incomplete ? "" : encodeCard(me);
  const link = origin && payload ? origin + "/#" + payload : "";
  const saved = !!selected && cards.some((c) => encodeCard(c) === encodeCard(selected));

  useEffect(() => {
    setOrigin(location.origin);
    function restore(event?: StorageEvent) {
      if (event?.key && event.key !== BOOK) return;
      try {
        const data: unknown = JSON.parse(localStorage.getItem(BOOK) || "[]");
        if (Array.isArray(data))
          setCards(
            data.flatMap((item) => (typeof item === "string" ? decodeCard(item) || [] : [])),
          );
      } catch {
        setNotice("이 브라우저에서 저장된 명함을 읽지 못했어요.");
      }
    }
    function incoming() {
      if (!location.hash) return;
      setPending(location.hash.slice(1));
      history.replaceState(history.state, "", location.pathname + location.search);
    }
    restore();
    incoming();
    window.addEventListener("hashchange", incoming);
    window.addEventListener("storage", restore);
    return () => {
      window.removeEventListener("hashchange", incoming);
      window.removeEventListener("storage", restore);
    };
  }, []);

  useEffect(() => {
    // An external edit or deletion must not silently replace an enlarged QR or PNG.
    setFlipped(false);
    setOverlay((current) => (current === "qr" || current === "export" ? null : current));
  }, [payload]);

  useEffect(() => {
    if (!pending || overlay) return;
    const card = decodeCard(pending);
    setSelected(card);
    setOverlay(card ? "contact" : "invalid");
    setPending("");
  }, [pending, overlay]);

  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(""), 3200);
    return () => clearTimeout(timeout);
  }, [notice]);

  function openContact(card: Card) {
    setSelected(card);
    setOverlay("contact");
  }
  function edit(item: OwnCard | null, mode: EditorMode = "edit") {
    setEditing(item);
    setOverlay(mode);
  }
  function finish() {
    setFlipped(false);
    setOverlay(null);
    setEditing(null);
  }
  function removePhoto(url: string) {
    commit((previous) => detachPhoto(previous, url));
    setEditing((item) =>
      item?.card.photo === url ? { ...item, card: { ...item.card, photo: "" } } : item,
    );
  }
  function restyle(change: Pick<Card, "design"> | Pick<Card, "theme">) {
    const styled = { ...me, ...change };
    if (encodeCard(styled).length > MAX_PAYLOAD_SIZE) {
      setNotice("명함 내용이 너무 길어요. 연락처나 링크를 줄인 뒤 다시 선택하세요.");
      return;
    }
    if (active) {
      commit((previous) => saveOwnCard(previous, active, styled, active.label));
      setFlipped(false);
    } else {
      setSample(styled);
      setFlipped(false);
    }
  }
  function changeBook() {
    if (!selected) return;
    const next = saved
      ? cards.filter((c) => encodeCard(c) !== encodeCard(selected))
      : [selected, ...cards];
    setOverlay(null);
    try {
      localStorage.setItem(BOOK, JSON.stringify(next.map(encodeCard)));
      setCards(next);
      setNotice(saved ? "명함을 삭제했어요." : "명함첩에 저장했어요.");
    } catch {
      setNotice("저장하지 못했어요. 브라우저 저장 공간을 확인해 주세요.");
    }
  }
  function close() {
    setEditing(null);
    setOverlay(null);
  }
  const sending = page === "send";
  return (
    <>
      <header>
        <div className="bar">
          <button
            className="brand"
            onClick={() => {
              setPage("send");
              setFlipped(false);
            }}
          >
            <Mark />
            Wavecard
          </button>
          <nav aria-label="메인 메뉴">
            {pages.map(([id, label, Icon]) => (
              <button
                key={id}
                aria-current={page === id ? "page" : undefined}
                onClick={() => {
                  setPage(id);
                  setFlipped(false);
                }}
              >
                <Icon />
                {label}
              </button>
            ))}
          </nav>
          <button className="help" aria-label="사용 방법" onClick={() => setOverlay("help")}>
            <CircleHelp />
            <span>사용 방법</span>
          </button>
        </div>
      </header>
      <main>
        {page === "book" ? (
          <Book
            cards={cards}
            open={openContact}
            receive={() => setPage("receive")}
            backupOpen={overlay === "backup"}
            setBackupOpen={(open) => setOverlay(open ? "backup" : null)}
            restored={(next, added) => {
              setCards(next);
              setOverlay(null);
              setNotice(
                added ? "명함 " + added + "장을 복원했어요." : "모두 명함첩에 있는 명함이에요.",
              );
            }}
          />
        ) : (
          <div className={"workspace " + page}>
            {sending ? (
              <section className="my-card">
                <div className="toolbar">
                  <h1>내 명함{!active && <small>예시</small>}</h1>
                  <div className="toolbar">
                    <button
                      className="edit export-button"
                      disabled={incomplete}
                      aria-label="명함 이미지 저장"
                      title="명함 이미지 저장"
                      onClick={() => setOverlay("export")}
                    >
                      <Download />
                      <span>이미지 저장</span>
                    </button>
                    <button className="edit" onClick={() => edit(active)}>
                      <Pencil />
                      명함 편집
                    </button>
                  </div>
                </div>
                {active && (
                  <OwnCardPicker
                    list={list}
                    choose={(id) => {
                      commit((previous) => chooseOwnCard(previous, id));
                      setFlipped(false);
                    }}
                    duplicate={() => edit(active, "duplicate")}
                    add={() => edit(null, "add")}
                  />
                )}
                {temporary && (
                  <p className="error" role="alert">
                    저장 공간을 사용할 수 없어 변경 사항은 이 탭에만 남아요.
                  </p>
                )}
                <div className={"flipper " + (flipped && !incomplete ? "turned" : "")}>
                  <div className="front" aria-hidden={flipped && !incomplete}>
                    <BusinessCard card={me} />
                  </div>
                  <div
                    className="back"
                    aria-hidden={!flipped || incomplete}
                    style={{ backgroundColor: colors[me.theme] }}
                  >
                    <button
                      tabIndex={flipped && !incomplete ? 0 : -1}
                      onClick={() => setOverlay("qr")}
                      aria-label="명함 뒷면 QR 코드 확대"
                    >
                      <QR link={link} />
                    </button>
                  </div>
                </div>
                <DesignPicker card={me} onChange={(design) => restyle({ design })} />
                <div className="toolbar">
                  <Palette value={me.theme} onChange={(theme) => restyle({ theme })} />
                  <button
                    className="flip"
                    disabled={incomplete}
                    aria-pressed={flipped && !incomplete}
                    onClick={() => setFlipped(!flipped)}
                  >
                    <RotateCw />
                    뒤집기
                  </button>
                </div>
                {canImport && (
                  <button className="text-button" onClick={() => setOverlay("help")}>
                    내 명함 가져오기
                  </button>
                )}
              </section>
            ) : (
              <section className="receive-copy">
                <h1>명함 받기</h1>
                <p>
                  QR 코드를 스캔하거나 초음파로 받아 보세요.
                  <br />
                  받은 명함을 확인한 뒤 명함첩에 저장할 수 있어요.
                </p>
              </section>
            )}
            {sending && incomplete ? (
              <section className="panel">
                <h2>임시 저장한 명함이에요</h2>
                <p>명함 편집에서 연락처를 추가하면 이 명함을 보낼 수 있어요.</p>
              </section>
            ) : (
              <Exchange
                paused={Boolean(overlay || pending)}
                key={page}
                sending={sending}
                payload={payload}
                link={link}
                onCard={openContact}
                expand={() => setOverlay("qr")}
              />
            )}
          </div>
        )}
      </main>
      {ios && !installed && sending && (
        <button className="text-button" onClick={() => setOverlay("help")}>
          아이폰 홈 화면에 추가하는 방법
        </button>
      )}
      <footer>
        <LockKeyhole size={15} />
        명함첩은 이 브라우저에만 저장돼요.
      </footer>
      {notice && (
        <div className="toast" role="status">
          <Check size={18} />
          {notice}
        </div>
      )}
      {overlay === "export" && !incomplete && (
        <Modal title="명함 이미지 저장" close={close}>
          <CardExport key={payload} card={me} ios={ios} />
        </Modal>
      )}
      {(overlay === "edit" || overlay === "add" || duplicating) && (
        <Modal
          title={duplicating ? "명함 복제" : overlay === "add" ? "명함 추가" : "명함 편집"}
          close={close}
        >
          <CardEditor
            card={editing?.card ?? { ...blank, theme: me.theme, design: me.design }}
            initialLabel={
              duplicating && editing ? copyLabel(list, editing) : (editing?.label ?? "")
            }
            duplicating={duplicating}
            photosEnabled={photosEnabled}
            onPhotoDeleted={removePhoto}
            save={(card, label) => {
              const saved = commit((previous) =>
                duplicating && editing
                  ? duplicateOwnCard(previous, editing, card, label)
                  : saveOwnCard(previous, editing, card, label),
              );
              if (saved) finish();
              return saved;
            }}
            clear={
              editing && !duplicating
                ? () => {
                    commit((previous) => deleteOwnCard(previous, editing));
                    finish();
                  }
                : undefined
            }
          />
        </Modal>
      )}
      {overlay === "contact" && selected && (
        <Modal title={saved ? "저장한 명함" : "받은 명함"} close={close}>
          <Contact card={selected} saved={saved} change={changeBook} />
        </Modal>
      )}
      {overlay === "invalid" && (
        <Modal title="명함을 열 수 없어요" close={close}>
          <p>상대방에게 새 링크나 QR 코드를 요청해 주세요.</p>
        </Modal>
      )}
      {overlay === "qr" && !incomplete && (
        <Modal title={me.name + "님의 QR 코드"} close={close}>
          <PrintableQR link={link} />
        </Modal>
      )}
      {overlay === "help" && (
        <Modal title="사용 방법" close={close}>
          <div className="guide">
            <HomeScreenGuide
              installed={installed}
              offlineReady={offlineReady}
              importCard={
                installed
                  ? (card) => {
                      commit((previous) => importOwnCard(previous, card));
                      finish();
                    }
                  : undefined
              }
            />
            <h3>내 명함 만들기</h3>
            <p>
              명함 아래에서 디자인과 색상을 고르고 명함 편집에서 내 정보를 입력하세요. 저장한 명함은
              디자인을 바꾸면 바로 반영돼요.
            </p>
            <h3>내 명함 여러 장 쓰기</h3>
            <p>
              첫 명함을 저장한 뒤 명함 추가를 누르면 빈 양식이 열려요. 기존 내용을 쓰려면 명함을
              고르고 복제를 누르세요. 명함 구분에 적은 이름은 나만 볼 수 있어요. 보내기 화면에서
              선택한 한 장만 공유돼요.
            </p>
            <h3>QR 코드와 링크</h3>
            <p>
              기본 카메라로 코드를 스캔하거나 받기에서 QR 이미지를 선택하세요. 링크를 가진 사람은
              누구나 보낸 정보를 볼 수 있어요. 보낸 링크는 나중에 수정하거나 거둘 수 없어요.
            </p>
            <h3>초음파로 교환하기</h3>
            <p>
              두 기기에서 초음파를 선택하세요. 받는 쪽에서 초음파 받기를 누르고 마이크 사용을
              허용하세요. 수신 준비 완료가 뜨면 가까이에서 보내세요. 주변 기기도 받을 수 있어요.
              신호가 안 잡히면 보내는 쪽만 소리 모드로 전환하세요. 이때는 삐 소리가 나요.
            </p>
            <h3>받은 명함 보관하기</h3>
            <p>
              기기를 바꾸거나 브라우저 데이터를 지우기 전에 명함첩에서 백업·복원을 누르고 백업
              파일을 저장하세요. 새 기기에서 같은 메뉴를 열고 파일을 선택하면 받은 명함을 복원할 수
              있어요. 휴대폰 연락처 앱에 넣으려면 주소록용 저장을 누르세요.
            </p>
          </div>
        </Modal>
      )}
    </>
  );
}
