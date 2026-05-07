import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { logger } from "./logger";

/**
 * Synthesizes speech using the Microsoft Edge TTS service.
 * Uses the msedge-tts package which correctly handles the auth handshake
 * and WebSocket protocol.
 */
export async function synthesizeSpeech(
  text: string,
  voice: string,
  signal?: AbortSignal
): Promise<Buffer> {
  const tts = new MsEdgeTTS();

  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);

  return new Promise<Buffer>((resolve, reject) => {
    let settled = false;

    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };

    const timer = setTimeout(() => {
      settle(() => reject(new Error("TTS request timed out after 30s")));
    }, 30_000);

    if (signal) {
      signal.addEventListener("abort", () => {
        clearTimeout(timer);
        settle(() => reject(new Error("Request aborted")));
      });
    }

    const { audioStream } = tts.toStream(text);
    const chunks: Buffer[] = [];

    audioStream.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
    });

    audioStream.on("end", () => {
      clearTimeout(timer);
      if (chunks.length === 0) {
        settle(() => reject(new Error("No audio data received from TTS service")));
      } else {
        settle(() => resolve(Buffer.concat(chunks)));
      }
    });

    audioStream.on("error", (err: Error) => {
      clearTimeout(timer);
      logger.warn({ err: err.message }, "TTS stream error");
      settle(() => reject(new Error(`TTS error: ${err.message}`)));
    });
  });
}
