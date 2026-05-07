import { randomUUID } from "crypto";
import { logger } from "./logger";

const TTS_WS_URL =
  "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1";
const TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4";

const AUDIO_SEPARATOR = "Path:audio\r\n";

function buildSpeechConfigMessage(connectionId: string): string {
  const timestamp = new Date().toISOString();
  const config = {
    context: {
      synthesis: {
        audio: {
          metadataoptions: {
            sentenceBoundaryEnabled: "false",
            wordBoundaryEnabled: "false",
          },
          outputFormat: "audio-24khz-48kbitrate-mono-mp3",
        },
      },
    },
  };

  return (
    `X-Timestamp:${timestamp}\r\n` +
    `Content-Type:application/json; charset=utf-8\r\n` +
    `Path:speech.config\r\n\r\n` +
    JSON.stringify(config)
  );
}

function buildSsmlMessage(connectionId: string, text: string, voice: string): string {
  const timestamp = new Date().toISOString();
  const requestId = randomUUID().replace(/-/g, "");
  const ssml =
    `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>` +
    `<voice name='${voice}'>${escapeXml(text)}</voice>` +
    `</speak>`;

  return (
    `X-Timestamp:${timestamp}\r\n` +
    `X-RequestId:${requestId}\r\n` +
    `Content-Type:application/ssml+xml\r\n` +
    `Path:ssml\r\n\r\n` +
    ssml
  );
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export async function synthesizeSpeech(
  text: string,
  voice: string,
  signal?: AbortSignal
): Promise<Buffer> {
  const connectionId = randomUUID().replace(/-/g, "");
  const url = `${TTS_WS_URL}?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}&ConnectionId=${connectionId}`;

  return new Promise<Buffer>((resolve, reject) => {
    const audioChunks: Buffer[] = [];
    let ws: WebSocket;

    const cleanup = () => {
      try {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.close();
        }
      } catch {
        // ignore
      }
    };

    if (signal) {
      signal.addEventListener("abort", () => {
        cleanup();
        reject(new Error("Request aborted"));
      });
    }

    try {
      ws = new WebSocket(url, {
        headers: {
          Origin: "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold",
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0",
        },
      } as WebSocketInit);
    } catch (err) {
      reject(err);
      return;
    }

    const timeout = setTimeout(
      () => {
        cleanup();
        reject(new Error("TTS WebSocket connection timed out"));
      },
      30_000
    );

    ws.addEventListener("open", () => {
      try {
        ws.send(buildSpeechConfigMessage(connectionId));
        ws.send(buildSsmlMessage(connectionId, text, voice));
      } catch (err) {
        clearTimeout(timeout);
        cleanup();
        reject(err);
      }
    });

    ws.addEventListener("message", (event: MessageEvent) => {
      const data = event.data;

      if (typeof data === "string") {
        if (data.includes("Path:turn.end")) {
          clearTimeout(timeout);
          cleanup();
          if (audioChunks.length === 0) {
            reject(new Error("No audio data received from TTS service"));
            return;
          }
          resolve(Buffer.concat(audioChunks));
        }
      } else if (data instanceof ArrayBuffer) {
        const buf = Buffer.from(data);
        const headerStr = buf.toString("binary");
        const sepIdx = headerStr.indexOf(AUDIO_SEPARATOR);
        if (sepIdx !== -1) {
          const audioStart = sepIdx + AUDIO_SEPARATOR.length;
          const audioBuf = buf.subarray(audioStart);
          if (audioBuf.length > 0) {
            audioChunks.push(audioBuf);
          }
        }
      } else if (data instanceof Blob) {
        (data as Blob).arrayBuffer().then((ab) => {
          const buf = Buffer.from(ab);
          const headerStr = buf.toString("binary");
          const sepIdx = headerStr.indexOf(AUDIO_SEPARATOR);
          if (sepIdx !== -1) {
            const audioStart = sepIdx + AUDIO_SEPARATOR.length;
            const audioBuf = buf.subarray(audioStart);
            if (audioBuf.length > 0) {
              audioChunks.push(audioBuf);
            }
          }
        }).catch((err) => {
          logger.warn({ err }, "Failed to convert Blob to ArrayBuffer");
        });
      }
    });

    ws.addEventListener("error", (event: Event) => {
      clearTimeout(timeout);
      cleanup();
      reject(new Error(`TTS WebSocket error: ${(event as ErrorEvent).message ?? "unknown"}`));
    });

    ws.addEventListener("close", (event: CloseEvent) => {
      clearTimeout(timeout);
      if (audioChunks.length > 0) {
        resolve(Buffer.concat(audioChunks));
      } else if (!event.wasClean) {
        reject(
          new Error(`TTS WebSocket closed unexpectedly (code ${event.code}): ${event.reason}`)
        );
      }
    });
  });
}
