import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Wavecard",
    short_name: "Wavecard",
    lang: "ko",
    description: "QR 코드와 초음파로 명함을 교환하고 받은 명함을 보관하세요.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f6f8fd",
    theme_color: "#ffffff",
    icons: [
      { src: "/wavecard-192.png", sizes: "192x192", type: "image/png" },
      { src: "/wavecard-512.png", sizes: "512x512", type: "image/png" },
      { src: "/wavecard-1024.png", sizes: "1024x1024", type: "image/png", purpose: "maskable" },
    ],
  };
}
