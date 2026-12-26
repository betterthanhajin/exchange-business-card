// The export surface uses the same card component and CSS at its design size.
// Paint native SVGs, local thumbnails and measured text instead of embedding
// HTML in an SVG foreignObject, which can make a canvas unreadable in Safari.
const SCALE = 3;
const WIDTH = 560;
const HEIGHT = 330;

function loadImage(src: string) {
  const image = new Image();
  image.src = src;
  return image.decode().then(() => image);
}

function vector(svg: SVGSVGElement, width: number, height: number) {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  const css = getComputedStyle(svg);
  copy.setAttribute("width", String(width * SCALE));
  copy.setAttribute("height", String(height * SCALE));
  copy.style.color = css.color;
  copy.style.strokeWidth = css.strokeWidth;
  copy.style.backgroundImage = css.backgroundImage;
  for (const name of ["--ink", "--tint", "--deep", "--pale"]) {
    copy.style.setProperty(name, css.getPropertyValue(name));
  }
  // The minimal design hides its two circles when a portrait occupies that spot.
  const circles = copy.querySelectorAll("circle");
  svg.querySelectorAll("circle").forEach((circle, i) => {
    if (getComputedStyle(circle).display === "none") circles[i].remove();
  });
  const xml = new XMLSerializer().serializeToString(copy);
  return loadImage("data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml));
}

export async function makeCardImage(paper: HTMLElement) {
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * SCALE;
  canvas.height = HEIGHT * SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.scale(SCALE, SCALE);
  const origin = paper.getBoundingClientRect();
  if (Math.abs(origin.width - WIDTH) > 1) throw new Error("Card is not ready");
  const style = getComputedStyle(paper);
  ctx.fillStyle = style.backgroundColor;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const items = paper.querySelectorAll<HTMLElement | SVGSVGElement>("svg, img, span, strong");
  for (const item of items) {
    const box = item.getBoundingClientRect();
    const { width, height } = box;
    if (!width || !height) continue;
    const x = box.left - origin.left;
    const y = box.top - origin.top;
    const css = getComputedStyle(item);
    if (item instanceof SVGSVGElement) {
      ctx.drawImage(await vector(item, width, height), x, y, width, height);
    } else if (item instanceof HTMLImageElement) {
      if (!item.src.startsWith("data:image/webp;base64,")) throw new Error("Invalid thumbnail");
      const image = await loadImage(item.src);
      const portrait = item.classList.contains("portrait");
      ctx.save();
      ctx.beginPath();
      if (portrait) {
        ctx.arc(x + width / 2, y + height / 2, width / 2, 0, Math.PI * 2);
        ctx.lineWidth = WIDTH * 0.013;
        ctx.strokeStyle = "white";
        ctx.stroke();
      } else {
        ctx.roundRect(x, y, width, height, parseFloat(css.borderRadius));
        ctx.fillStyle = css.backgroundColor;
        ctx.fill();
      }
      ctx.clip();
      ctx.drawImage(image, x, y, width, height);
      ctx.restore();
    } else {
      if (item.parentElement?.classList.contains("studio")) {
        const mark = getComputedStyle(item.parentElement, "::before");
        if (mark.content === '""') {
          const size = parseFloat(mark.width);
          const left = item.parentElement.getBoundingClientRect().left - origin.left;
          ctx.fillStyle = mark.backgroundColor;
          ctx.beginPath();
          ctx.roundRect(left, y + (height - size) / 2, size, size, [
            size / 2,
            0,
            size / 2,
            size / 2,
          ]);
          ctx.fill();
        }
      }
      const centered = css.textAlign === "center";
      ctx.fillStyle = css.color;
      ctx.font = css.fontWeight + " " + css.fontSize + " " + css.fontFamily;
      ctx.letterSpacing = css.letterSpacing;
      ctx.textAlign = centered ? "center" : "left";
      ctx.textBaseline = "middle";
      ctx.fillText(item.textContent || "", centered ? x + width / 2 : x, y + height / 2, width);
    }
  }
  return new Promise<File>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(new File([blob], "wavecard.png", { type: "image/png" }));
      else reject(new Error("PNG encoding failed"));
    }, "image/png");
  });
}
