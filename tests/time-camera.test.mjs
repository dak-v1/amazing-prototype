import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../server/app.mjs";

const networkFetch = globalThis.fetch;
const photo = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

describe("Now photo reconstruction", () => {
  let server;
  let base;
  let token;

  function upload(year, body = photo, guest = token) {
    return networkFetch(`${base}/api/now/reimagine/${year}`, {
      method: "POST",
      headers: { "Content-Type": "image/jpeg", "x-heirloom-guest": guest },
      body,
    });
  }

  beforeEach(async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.stubEnv("OPENAI_IMAGE_MODEL", "");
    vi.stubEnv("ELEVENLABS_API_KEY", "");
    vi.stubEnv("ELEVENLABS_VOICE_ID", "");
    server = createApp({ seedSamples: false, databaseUrl: "" }).app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
    base = `http://127.0.0.1:${server.address().port}`;
    ({ token } = await networkFetch(`${base}/api/guest`, { method: "POST" }).then((response) => response.json()));
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await new Promise((resolve) => server.close(resolve));
  });

  it("rejects invalid guests, years, and photos before calling the provider", async () => {
    const provider = vi.fn();
    vi.stubGlobal("fetch", provider);
    expect((await upload(1950, photo, "invalid")).status).toBe(401);
    expect((await upload(1800)).status).toBe(400);
    expect((await upload(1990, "not a JPEG")).status).toBe(400);
    expect(provider).not.toHaveBeenCalled();
  });

  it("uses the same original photo for every period and returns the edited JPEG", async () => {
    const provider = vi.fn(async (url, options) => {
      expect(url).toBe("https://api.openai.com/v1/images/edits");
      expect(options.body.get("model")).toBe("gpt-image-2.5-sunburst");
      expect(Buffer.from(await options.body.get("image[]").arrayBuffer())).toEqual(photo);
      return Response.json({ data: [{ b64_json: photo.toString("base64") }] });
    });
    vi.stubGlobal("fetch", provider);
    for (const year of [2010, 1990, 1950]) {
      const response = await upload(year);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/jpeg");
      expect(Buffer.from(await response.arrayBuffer())).toEqual(photo);
      expect(provider.mock.lastCall[1].body.get("prompt")).toContain(`around ${year}`);
    }
  });

  it.each([false, true])("narrates the four images in order with ElevenLabs fallback=%s", async (fallback) => {
    vi.stubEnv("ELEVENLABS_API_KEY", "test-elevenlabs");
    vi.stubEnv("ELEVENLABS_VOICE_ID", "test-voice");
    const script = {
      now: "A classroom with a whiteboard.",
      y2010: "In the imagined 2010 view, a projector hangs from the ceiling.",
      y1990: "In the imagined 1990 view, a chalkboard replaces the whiteboard.",
      y1950: "In the imagined 1950 view, wooden desks fill the room.",
    };
    const images = Object.fromEntries(Object.keys(script).map((key, index) => [
      key, `data:image/jpeg;base64,${Buffer.from([index]).toString("base64")}`,
    ]));
    const provider = vi.fn(async (url) => {
      if (url.endsWith("/responses")) {
        return Response.json({ output: [{ content: [{ type: "output_text", text: JSON.stringify(script) }] }] });
      }
      if (fallback && url.includes("elevenlabs")) return new Response(null, { status: 429 });
      return new Response("test audio");
    });
    vi.stubGlobal("fetch", provider);
    const response = await networkFetch(`${base}/api/now/narrate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-heirloom-guest": token },
      body: JSON.stringify({ images }),
    });
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.provider).toBe(fallback ? "openai" : "elevenlabs");
    expect(result.clips.map((clip) => clip.text)).toEqual(Object.values(script));
    const content = JSON.parse(provider.mock.calls[0][1].body).input[0].content;
    expect(content.filter((item) => item.type === "input_image").map((item) => item.image_url)).toEqual(Object.values(images));
    const speechCalls = provider.mock.calls.filter(([url]) => url.includes(fallback ? "/audio/speech" : "/text-to-speech/test-voice"));
    expect(speechCalls).toHaveLength(4);
  });
});
