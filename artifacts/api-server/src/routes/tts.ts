import { Router, type IRouter } from "express";
import { synthesizeSpeech } from "../lib/edge-tts";
import { GenerateTtsBody, GeneratePreviewBody } from "@workspace/api-zod";

const VALID_VOICES = new Set([
  // Main voices
  "en-GB-RyanNeural",
  "en-US-ChristopherNeural",
  "en-IE-ConnorNeural",
  // Lab voices
  "en-GB-ThomasNeural",
  "en-US-GuyNeural",
  "en-AU-WilliamNeural",
  "en-US-EricNeural",
]);

const PREVIEW_TEXT =
  "In the year 1453, the fall of Constantinople marked the end of the Byzantine Empire — and the dawn of a new age that would reshape the entire world.";

const router: IRouter = Router();

router.post("/tts", async (req, res): Promise<void> => {
  const parsed = GenerateTtsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { text, voice } = parsed.data;

  if (!VALID_VOICES.has(voice)) {
    res.status(400).json({ error: `Invalid voice: ${voice}` });
    return;
  }

  if (text.length > 20000) {
    res.status(400).json({ error: "Text too long. Maximum 20,000 characters." });
    return;
  }

  req.log.info({ voice, textLength: text.length }, "Generating TTS audio");

  const audioBuffer = await synthesizeSpeech(text, voice);
  res.set("Content-Type", "audio/mpeg");
  res.set("Content-Length", String(audioBuffer.length));
  res.set("Content-Disposition", "inline");
  res.send(audioBuffer);
});

router.post("/preview", async (req, res): Promise<void> => {
  const parsed = GeneratePreviewBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { voice } = parsed.data;

  if (!VALID_VOICES.has(voice)) {
    res.status(400).json({ error: `Invalid voice: ${voice}` });
    return;
  }

  req.log.info({ voice }, "Generating voice preview");

  const audioBuffer = await synthesizeSpeech(PREVIEW_TEXT, voice);
  res.set("Content-Type", "audio/mpeg");
  res.set("Content-Length", String(audioBuffer.length));
  res.set("Content-Disposition", "inline");
  res.send(audioBuffer);
});

export default router;
