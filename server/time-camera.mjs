import express from "express";
import { mountTimelineNarration } from "./timeline-narration.mjs";

const eras = {
  2010: "Early 2010s Singapore: period-appropriate vehicles, electronics, furnishings, clothing and signs. Retain contemporary infrastructure already plausible in 2010.",
  1990: "Around 1990 in Singapore: period-appropriate vehicles, electronics, furnishings, clothing and signs. Many modern buildings and public housing already existed.",
  1950: "Around 1950 in Singapore: late-colonial streets and interiors, period vehicles, furnishings, clothing and shopfronts. Where appropriate, replace post-1950 construction with plausible lower-rise surroundings for the same setting.",
};

export function mountTimeCamera(app, verifyGuest, rateLimiter) {
  mountTimelineNarration(app, verifyGuest, rateLimiter);
  const canGenerate = rateLimiter({ limit: 12, windowMs: 10 * 60_000 });
  const canUseIp = rateLimiter({ limit: 60, windowMs: 10 * 60_000 });
  const activeGuests = new Set();

  app.post("/api/now/reimagine/:year", (req, res, next) => {
    const guest = verifyGuest(req);
    if (!guest) return res.status(401).json({ error: "Missing or invalid guest token." });
    if (!Object.hasOwn(eras, req.params.year)) return res.status(400).json({ error: "Choose a year on the timeline." });
    if (!process.env.OPENAI_API_KEY?.trim()) return res.status(503).json({ error: "AI image generation is unavailable on this server." });
    if (!req.is("image/jpeg")) return res.status(415).json({ error: "The camera needs to submit a JPEG photo." });
    if (activeGuests.has(guest)) return res.status(409).json({ error: "A reconstruction is already in progress. Try again shortly." });
    if (!canGenerate(guest) || !canUseIp(req.ip)) return res.status(429).json({ error: "The camera has reached its generation limit. Try again in a few minutes." });
    res.locals.timeCameraGuest = guest;
    next();
  }, express.raw({ type: "image/jpeg", limit: "1500kb", inflate: false }), async (req, res) => {
    const photo = req.body;
    if (!Buffer.isBuffer(photo) || photo.length < 4 || photo[0] !== 0xff || photo[1] !== 0xd8 || photo.at(-2) !== 0xff || photo.at(-1) !== 0xd9) {
      return res.status(400).json({ error: "That photo could not be read. Take another photo and try again." });
    }
    const guest = res.locals.timeCameraGuest;
    if (activeGuests.has(guest)) return res.status(409).json({ error: "A reconstruction is already in progress. Try again shortly." });
    const { year } = req.params;
    const form = new FormData();
    form.set("model", process.env.OPENAI_IMAGE_MODEL?.trim() || "gpt-image-2.5-sunburst");
    form.set("image[]", new Blob([photo], { type: "image/jpeg" }), "present.jpg");
    form.set("prompt", [
      `Reimagine this exact view in Singapore in or around ${year}. ${eras[year]}`,
      "Preserve the viewpoint, perspective, framing, and the recognizable layout of the scene and any structures likely to have existed then.",
      "Keep indoor scenes indoors and outdoor scenes outdoors. Update the physical details, materials and objects that would differ in this era. Use plausible details where the specific history is unknown.",
      "Create a natural-looking photograph. Do not add dates, borders, captions or watermarks, and do not rely on a vintage filter to convey the era.",
    ].join(" "));
    form.set("output_format", "jpeg");
    form.set("quality", "medium");
    form.set("size", "auto");

    const disconnected = new AbortController();
    const onClose = () => { if (!res.writableEnded) disconnected.abort(); };
    res.on("close", onClose);
    activeGuests.add(guest);
    try {
      const result = await fetch("https://api.openai.com/v1/images/edits", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY.trim()}` },
        body: form,
        signal: AbortSignal.any([disconnected.signal, AbortSignal.timeout(110_000)]),
      });
      if (!result.ok) {
        console.warn("[time-camera] Image API returned HTTP", result.status);
        const message = result.status === 429 ? "The image service is busy or has reached its usage limit." :
          result.status === 401 || result.status === 403 ? "The server’s OpenAI project needs access to image generation." :
          result.status === 400 ? "The image service could not process this photo." : "The image service is unavailable.";
        return res.status(result.status === 429 ? 429 : 502).json({ error: message });
      }
      const image = (await result.json()).data?.[0]?.b64_json;
      if (typeof image !== "string" || !image) return res.status(502).json({ error: "The image service returned no reconstruction." });
      return res.type("image/jpeg").send(Buffer.from(image, "base64"));
    } catch (error) {
      if (disconnected.signal.aborted) return;
      console.warn("[time-camera] Image generation failed", error instanceof Error ? error.name : "UnknownError");
      return res.status(502).json({ error: "The reconstruction did not finish. Try again." });
    } finally {
      activeGuests.delete(guest);
      res.off("close", onClose);
    }
  });
}
