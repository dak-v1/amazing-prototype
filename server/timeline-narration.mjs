const chapters = [
  ["now", "Now · Original photo"],
  ["y2010", "2010 · AI reconstruction"],
  ["y1990", "1990 · AI reconstruction"],
  ["y1950", "1950 · AI reconstruction"],
];
const jpegUrl = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;

async function post(url, headers, body, signal) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) throw new Error(`Timeline provider returned HTTP ${response.status}`);
  return response;
}

async function describeTimeline(images, headers, signal) {
  const content = chapters.flatMap(([key, label]) => [
    { type: "input_text", text: label },
    { type: "input_image", image_url: images[key], detail: "low" },
  ]);
  const response = await post("https://api.openai.com/v1/responses", headers, {
    model: "gpt-5-mini",
    instructions: [
      "Write a four-chapter English audio tour for a Singapore heritage app, in order Now, 2010, 1990, 1950.",
      "Use one or two short spoken sentences per chapter. Start each historical chapter by saying its year.",
      "For Now, identify the scene and describe a concrete detail in the original photo. For each historical chapter, describe concrete visible changes compared with the preceding image. Refer to the original photo if helpful.",
      "Discuss only details you can see. Say each past view is imagined or reconstructed, and never treat its details as proof of the actual location's history. When little has changed, say what looks similar.",
      "Use natural museum-guide language. Omit stage directions, markdown, and audio tags.",
    ].join(" "),
    input: [{ role: "user", content }],
    reasoning: { effort: "low" },
    max_output_tokens: 1200,
    store: false,
    text: { format: { type: "json_schema", name: "timeline_narration", strict: true, schema: {
      type: "object",
      properties: Object.fromEntries(chapters.map(([key]) => [key, { type: "string" }])),
      required: chapters.map(([key]) => key),
      additionalProperties: false,
    } } },
  }, signal);
  const result = await response.json();
  const output = result.output?.flatMap((item) => item.content ?? []).find((item) => item.type === "output_text");
  const script = JSON.parse(output?.text ?? "{}");
  const lines = chapters.map(([key]) => typeof script[key] === "string" ? script[key].trim().slice(0, 500) : "");
  if (lines.some((line) => !line)) throw new Error("The timeline script is incomplete.");
  return lines;
}

async function synthesize(lines, headers, signal) {
  const key = process.env.ELEVENLABS_API_KEY?.trim();
  const voice = process.env.ELEVENLABS_VOICE_ID?.trim();
  const render = async (renderLine) => Promise.all(lines.map(async (text) => {
    const response = await renderLine(text);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length) throw new Error("The narration provider returned no audio.");
    return { text, audio: bytes.toString("base64") };
  }));

  if (key && voice) {
    try {
      const clips = await render((text) => post(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`,
        { "xi-api-key": key },
        { text, model_id: "eleven_multilingual_v2" },
        AbortSignal.any([signal, AbortSignal.timeout(22_000)]),
      ));
      return { provider: "elevenlabs", clips };
    } catch (error) {
      if (signal.aborted) throw error;
      console.warn("[timeline-narration] ElevenLabs fallback:", error.message);
    }
  }

  const clips = await render((input) => post("https://api.openai.com/v1/audio/speech", headers, {
    model: "gpt-4o-mini-tts", voice: "marin", input, response_format: "mp3",
    instructions: "Speak like a warm and concise museum guide.",
  }, signal));
  return { provider: "openai", clips };
}

export function mountTimelineNarration(app, verifyGuest, rateLimiter) {
  const canNarrate = rateLimiter({ limit: 5, windowMs: 10 * 60_000 });
  const canUseIp = rateLimiter({ limit: 45, windowMs: 10 * 60_000 });
  const active = new Set();
  app.post("/api/now/narrate", async (req, res) => {
    const guest = verifyGuest(req);
    if (!guest) return res.status(401).json({ error: "Missing or invalid guest token." });
    const key = process.env.OPENAI_API_KEY?.trim();
    if (!key) return res.status(503).json({ error: "Timeline narration is unavailable on this server." });
    const images = req.body?.images;
    if (!chapters.every(([id]) => typeof images?.[id] === "string" && images[id].length <= 150_000 && jpegUrl.test(images[id]))) {
      return res.status(400).json({ error: "Narration needs the original photo and all three past views." });
    }
    if (active.has(guest)) return res.status(409).json({ error: "Narration is already being prepared." });
    if (!canNarrate(guest) || !canUseIp(req.ip)) return res.status(429).json({ error: "Too many narration requests. Try again later." });
    const disconnected = new AbortController();
    const onClose = () => { if (!res.writableEnded) disconnected.abort(); };
    res.on("close", onClose);
    active.add(guest);
    try {
      const signal = AbortSignal.any([disconnected.signal, AbortSignal.timeout(90_000)]);
      const headers = { Authorization: `Bearer ${key}` };
      const lines = await describeTimeline(images, headers, signal);
      return res.json(await synthesize(lines, headers, signal));
    } catch (error) {
      if (disconnected.signal.aborted) return;
      console.warn("[timeline-narration] Narration failed:", error.message);
      return res.status(502).json({ error: "Narration couldn’t be prepared. Try again." });
    } finally {
      active.delete(guest);
      res.off("close", onClose);
    }
  });
}
