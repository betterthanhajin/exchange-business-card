import assert from "node:assert/strict";
import sharp from "sharp";
import { chromium, webkit } from "playwright";

const base = process.env.WAVECARD_URL || "http://127.0.0.1:3000";
const useWebKit = process.argv.includes("--webkit");
const browser = useWebKit
  ? await webkit.launch()
  : await chromium.launch({ channel: process.env.CHROME_CHANNEL, args: ["--mute-audio"] });
const button = (frame, name) => frame.getByRole("button", { name, exact: true });

async function exchange(mode, withImages = false) {
  const audible = mode === "audible";
  const page = await browser.newPage({ viewport: { width: 900, height: 860 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route(base + "/pair", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: ["sender", "receiver"]
        .map((name) => '<iframe width="410" height="810" name="' + name + '" src="/"></iframe>')
        .join(""),
    }),
  );
  // The static preview disallows framing. Serve its HTML inside the test page.
  const html = await (await page.request.get(base)).text();
  await page.route(base + "/", (route) => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto(base + "/pair", { waitUntil: "networkidle" });
  const sender = page.frame({ name: "sender" });
  const receiver = page.frame({ name: "receiver" });

  // Keep every output inside the browser. The receiver gets only a synthetic
  // MediaStream, with no microphone permission or physical speaker required.
  for (const frame of [sender, receiver]) {
    await frame.evaluate(() => {
      const context = new AudioContext();
      window.sink = context.createMediaStreamDestination();
      window.AudioContext = class {
        constructor() {
          return context;
        }
      };
      const connect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function (target, ...args) {
        if (target === context.destination) {
          window.outputNode = this.constructor.name;
          target = window.sink;
        }
        return connect.call(this, target, ...args);
      };
      Object.defineProperty(navigator, "mediaDevices", {
        value: { getUserMedia: async () => parent.frames.sender.sink.stream },
      });
      if (window.name === "sender") {
        window.previousSession = navigator.audioSession?.type;
        const oscillator = context.createOscillator();
        window.background = context.createGain();
        window.background.gain.value = 0;
        oscillator.connect(window.background);
        window.background.connect(window.sink);
        oscillator.start();
        document.addEventListener("click", () => context.resume());
      }
    });
  }

  await button(sender, "그라데이션").click();
  if (withImages) {
    const buffer = await sharp({
      create: { width: 48, height: 48, channels: 3, background: "#275def" },
    })
      .png()
      .toBuffer();
    await button(sender, "명함 편집").click();
    const form = sender.getByRole("dialog");
    await form.getByLabel("이름", { exact: true }).fill("한서윤");
    await form.getByLabel("전화번호", { exact: true }).fill("01000000000");
    await form
      .getByLabel("로고 선택")
      .setInputFiles({ name: "company.png", mimeType: "image/png", buffer });
    await button(form, "로고 삭제").waitFor();
    await form
      .getByLabel("프로필 사진 선택")
      .setInputFiles({ name: "portrait.png", mimeType: "image/png", buffer });
    await button(form, "프로필 사진 삭제").waitFor();
    await button(form, "저장하기").click();
  }
  await button(receiver, "받기").click();
  for (const frame of [sender, receiver]) await button(frame, "초음파").click();
  if (audible) await button(sender, "소리 모드로 전환").click();
  await button(receiver, "초음파 받기").click();
  await receiver.waitForFunction(() => window.outputNode === "AudioWorkletNode");
  await receiver.getByText(/마이크에 소리가/).waitFor();
  if (mode === "silent") {
    await receiver.getByText(/마이크 입력이 없어요/).waitFor();
    await button(receiver, "초음파 받기").waitFor();
  } else {
    await sender.evaluate(() => {
      window.background.gain.value = 0.0001;
    });
    await receiver.getByText(/수신 준비 완료/).waitFor();
    await button(sender, audible ? "소리로 보내기" : "초음파 보내기").click();
    assert.equal(await sender.evaluate(() => window.outputNode), "AudioBufferSourceNode");
    await receiver
      .getByRole("dialog")
      .getByText("한서윤", { exact: true })
      .waitFor({ timeout: 25000 });
    assert.equal(await receiver.locator("dialog .paper").getAttribute("data-design"), "gradient");
    if (withImages) {
      await receiver.getByRole("dialog").getByAltText("로고").waitFor();
      await receiver.getByRole("dialog").getByAltText("프로필 사진").waitFor();
    }
    await sender.getByText(/신호 재생이 끝났어요/).waitFor({ timeout: 30000 });
  }
  assert.ok(await sender.evaluate(() => navigator.audioSession?.type === window.previousSession));
  assert.ok(
    await sender.evaluate(() =>
      window.sink.stream.getTracks().every((track) => track.readyState === "ended"),
    ),
  );
  assert.deepEqual(errors, []);
  await page.close();
  console.log("PASS", useWebKit ? "WebKit" : "Chromium", mode, withImages ? "W2" : "W1");
}

try {
  await exchange("ultrasonic");
  await exchange("ultrasonic", true);
  await exchange("audible", true);
  await exchange("silent");
} finally {
  await browser.close();
}
