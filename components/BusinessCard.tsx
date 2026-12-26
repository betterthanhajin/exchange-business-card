import { Globe, Mail, Phone } from "lucide-react";
import type { CSSProperties } from "react";
import { Card, colors } from "@/lib/card";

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

// Sweeping ellipses give each print the same continuous, engraved ribbon.
const rings = Array.from({ length: 106 }, (_, i) => {
  const t = i / 105;
  const angle = -36 + 188 * t;
  const cx = 449 + 84 * Math.sin(t * Math.PI * 2 - 1.1) + 58 * t;
  const cy = 381 - 432 * t + 72 * Math.sin(t * 2 * Math.PI + 0.35);
  return (
    <ellipse
      key={i}
      rx="155"
      ry={(49 + 27 * Math.sin(t * 5)).toFixed(2)}
      transform={
        "translate(" + cx.toFixed(2) + " " + cy.toFixed(2) + ") rotate(" + angle.toFixed(2) + ")"
      }
    />
  );
});

export function BusinessCard({ card }: { card: Card }) {
  return (
    <div className="paper" style={{ "--ink": colors[card.theme] } as CSSProperties}>
      <svg
        aria-hidden="true"
        className="ribbon"
        viewBox="0 0 560 330"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.55"
      >
        {rings}
      </svg>
      <div className="studio">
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
