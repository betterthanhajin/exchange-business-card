import Image from "next/image";
import { thumbnailURL } from "@/lib/card-media";
import { Globe, Mail, Phone } from "lucide-react";
import type { CSSProperties } from "react";
import { Card, colors, designs, type Design } from "@/lib/card";
import { CardArtwork } from "./CardArtwork";

export function Mark() {
  return (
    <svg viewBox="0 0 40 40" width="36" height="36" fill="none" aria-hidden="true">
      <path
        d="M4 16v8m8-16v24m8-29v34m8-29v24m8-16v8"
        stroke="currentColor"
        strokeWidth="5.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

const designNames: Record<Design, string> = {
  wave: "웨이브",
  minimal: "미니멀",
  monogram: "모노그램",
  geometric: "기하학",
  gradient: "그라데이션",
  dark: "다크",
};

export function DesignPicker({
  card,
  onChange,
}: {
  card: Card;
  onChange: (design: Design) => void;
}) {
  return (
    <div
      role="group"
      aria-label="명함 디자인"
      className="design-picker"
      style={{ "--ink": colors[card.theme] } as CSSProperties}
    >
      {designs.map((design) => (
        <button
          key={design}
          type="button"
          aria-pressed={card.design === design}
          onClick={() => onChange(design)}
        >
          <span className="paper thumbnail" data-design={design} aria-hidden="true">
            <CardArtwork design={design} name={card.name} small />
          </span>
          <span>{designNames[design]}</span>
        </button>
      ))}
    </div>
  );
}

export function BusinessCard({ card }: { card: Card }) {
  return (
    <div
      className="paper"
      data-design={card.design}
      style={{ "--ink": colors[card.theme] } as CSSProperties}
    >
      <CardArtwork design={card.design} name={card.name} hasPortrait={Boolean(card.portrait)} />
      {card.portrait && (
        <Image
          src={thumbnailURL(card.portrait)}
          alt="프로필 사진"
          className="portrait"
          unoptimized
          width={96}
          height={96}
        />
      )}
      <div className="studio">
        {card.logo ? (
          <Image
            src={thumbnailURL(card.logo)}
            alt="로고"
            className="logo"
            unoptimized
            width={64}
            height={64}
          />
        ) : (
          <svg viewBox="0 0 36 36" aria-hidden="true">
            {Array.from({ length: 12 }, (_, i) => (
              <rect
                key={i}
                x="16"
                y="0"
                width="4"
                height="14"
                fill="currentColor"
                transform={"rotate(" + i * 30 + " 18 18)"}
              />
            ))}
          </svg>
        )}
        <span>{card.company}</span>
      </div>
      <div className="identity">
        <strong>{card.name || "이름"}</strong>
        <span>{card.role}</span>
      </div>
      <div className="contact-lines">
        {card.phone && (
          <div>
            <Phone />
            <span>{card.phone}</span>
          </div>
        )}
        {card.email && (
          <div>
            <Mail />
            <span>{card.email}</span>
          </div>
        )}
        {card.web && (
          <div>
            <Globe />
            <span>{card.web.replace(/^https?:\/\//i, "")}</span>
          </div>
        )}
        {card.photo && <div>명함 사진 첨부</div>}
      </div>
    </div>
  );
}

const labels = ["블루", "차콜", "코랄", "그린", "바이올렛"];
export function Palette({ value, onChange }: { value: number; onChange: (color: number) => void }) {
  return (
    <div className="palette" role="group" aria-label="명함 색상">
      {colors.map((color, index) => (
        <button
          key={color}
          type="button"
          aria-label={labels[index]}
          aria-pressed={value === index}
          style={{ color }}
          onClick={() => onChange(index)}
        >
          <span />
        </button>
      ))}
    </div>
  );
}
