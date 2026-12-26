import type { Design } from "@/lib/card";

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

const gradients = Array.from({ length: 40 }, (_, i) => (
  <path
    key={i}
    d={`M${90 + i * 2} 350 Q${345 + i * 3} ${320 - i * 5} ${409 + i * 2} ${168 - i * 2} T650 ${14 - i * 3}`}
    opacity={(0.56 - 0.011 * i).toFixed(3)}
  />
));

const orbits = Array.from({ length: 61 }, (_, i) => (
  <ellipse
    key={i}
    rx="160"
    ry={17 + i * 2.25}
    transform={`rotate(${(i * 2.7).toFixed(1)})`}
    opacity={(0.95 - i * 0.007).toFixed(3)}
  />
));

const art = {
  wave: (
    <g stroke="currentColor" strokeWidth="1.55">
      {rings}
    </g>
  ),
  minimal: (
    <>
      <circle cx="57" cy="55" r="17" fill="currentColor" />
      <circle cx="88" cy="55" r="17" fill="currentColor" opacity=".5" />
      <path d="M40 168H520" stroke="currentColor" strokeWidth="1.4" />
    </>
  ),
  monogram: (
    <>
      <path d="M0 0H216V330H0Z" fill="var(--deep)" />
      <g stroke="var(--pale)" strokeWidth=".9">
        {Array.from({ length: 12 }, (_, i) => (
          <ellipse
            key={i}
            cx="108"
            cy="165"
            rx="85"
            ry="69"
            transform={`rotate(${i * 15} 108 165)`}
            opacity=".58"
          />
        ))}
        <circle cx="108" cy="165" r="62" />
      </g>
    </>
  ),
  geometric: (
    <>
      <path fill="var(--pale)" d="M340 0H560V330H340Z" />
      <path fill="currentColor" d="M340 0h110v110A110 110 0 0 1 340 0Z" />
      <path fill="var(--deep)" d="M450 110A110 110 0 0 1 560 0V110Z" />
      <path fill="var(--tint)" d="M340 110A110 110 0 0 1 450 220H340Z" />
      <path fill="currentColor" d="M450 110H560A110 110 0 0 1 450 220Z" />
      <path fill="var(--deep)" d="M340 220H450V330H340Z" />
      <circle fill="var(--pale)" cx="395" cy="275" r="55" />
      <path fill="currentColor" d="M450 220A110 110 0 0 1 560 330H450Z" />
      {Array.from({ length: 15 }, (_, i) => {
        const v = 7 * (i + 1);
        return (
          <path
            key={i}
            d={`M${340 + v} 110A${v} ${v} 0 0 1 340 ${110 + v}`}
            stroke="var(--deep)"
            strokeWidth="2"
          />
        );
      })}
    </>
  ),
  gradient: (
    <g stroke="white" strokeWidth=".9">
      {gradients}
    </g>
  ),
  dark: (
    <>
      <g transform="translate(480 166) rotate(-34)" stroke="var(--tint)" strokeWidth=".96">
        {orbits}
      </g>
      <circle cx="392" cy="67" r="4" fill="white" />
      <circle cx="440" cy="287" r="2.6" fill="white" />
    </>
  ),
};

const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("ko") : undefined;

function initial(name: string) {
  const value = name.trim().normalize() || "이름";
  return segmenter?.segment(value).containing(0)?.segment ?? Array.from(value)[0];
}

export function CardArtwork({
  design,
  name,
  small = false,
  hasPortrait = false,
}: {
  design: Design;
  name: string;
  small?: boolean;
  hasPortrait?: boolean;
}) {
  return (
    <>
      <svg aria-hidden="true" className="art" viewBox="0 0 560 330" fill="none">
        {art[design]}
        {small && (
          <g
            stroke="currentColor"
            strokeLinecap="round"
            className="type-sample"
            transform={design === "monogram" ? "translate(210 0)" : undefined}
          >
            {design === "minimal" ? (
              <>
                <path d="M50 218H153" strokeWidth="23" />
                <path d="M310 216H457M310 254H407" strokeWidth="13" opacity=".64" />
              </>
            ) : (
              <>
                <path d="M50 63H139M50 245H198M50 277H153" strokeWidth="13" opacity=".6" />
                <path d="M54 143H162" strokeWidth="25" />
              </>
            )}
          </g>
        )}
      </svg>
      {design === "monogram" && !hasPortrait && (
        <span className="initial" aria-hidden="true">
          {initial(name)}
        </span>
      )}
    </>
  );
}
