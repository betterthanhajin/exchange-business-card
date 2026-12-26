import { BotIdClient } from "botid/client";
import { storageEnabled } from "@/lib/storage/config";
import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const pretendard = localFont({
  src: "../node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2",
  weight: "100 900",
  display: "swap",
});
const geist = localFont({ src: "./fonts/GeistVF.woff", variable: "--geist", weight: "100 900" });

export const metadata: Metadata = {
  title: "Wavecard | 명함 교환",
  description: "나만의 명함을 만들고 QR 코드나 초음파로 교환하세요.",
  referrer: "no-referrer",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      {storageEnabled() && process.env.VERCEL === "1" && (
        <head>
          <BotIdClient
            protect={["POST", "DELETE"].map((method) => ({
              path: "/api/image-upload",
              method,
              advancedOptions: { checkLevel: "basic" as const },
            }))}
          />
        </head>
      )}
      <body className={pretendard.className + " " + geist.variable}>{children}</body>
    </html>
  );
}
