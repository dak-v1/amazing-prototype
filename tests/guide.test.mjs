import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../server/app.mjs";

const networkFetch = globalThis.fetch;
const question = {
  siteId: "thian-hock-keng",
  context: "The original Telok Ayer shoreline ran past the temple.",
  question: "Where was the sea?",
  hotspots: ["shore"],
};

describe("heritage guide API", () => {
  let server;
  let base;
  let token;
  const post = (path, body, authenticated = true) => networkFetch(base + "/api/guide/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(authenticated && { "x-heirloom-guest": token }) },
    body: JSON.stringify(body),
  });

  beforeEach(async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    vi.stubEnv("ELEVENLABS_API_KEY", "");
    vi.stubEnv("ELEVENLABS_AGENT_ID", "");
    server = createApp({ seedSamples: false }).app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
    base = "http://127.0.0.1:" + server.address().port;
    ({ token } = await networkFetch(base + "/api/guest", { method: "POST" }).then((response) => response.json()));
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await new Promise((resolve) => server.close(resolve));
  });

  it("requires guest authentication before accessing paid endpoints", async () => {
    for (const route of ["ask", "listen", "scribe"]) {
      expect((await post(route, question, false)).status).toBe(401);
    }
  });

  it("reports whether providers are available without exposing credentials", async () => {
    const status = () => networkFetch(base + "/api/guide/status").then((response) => response.json());
    expect(await status()).toEqual({ provider: null, openAiFallback: false });
    expect((await post("ask", question)).status).toBe(503);
    vi.stubEnv("OPENAI_API_KEY", "test-openai-key");
    vi.stubEnv("ELEVENLABS_API_KEY", "test-elevenlabs-key");
    expect(await status()).toEqual({ provider: "openai", openAiFallback: true });
    vi.stubEnv("ELEVENLABS_AGENT_ID", "test-agent");
    expect(await status()).toEqual({ provider: "elevenlabs", openAiFallback: true });
  });

  it("uses OpenAI to speak the confirmed question's answer after an ElevenLabs failure", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-openai-key");
    vi.stubEnv("ELEVENLABS_API_KEY", "test-elevenlabs-key");
    vi.stubEnv("ELEVENLABS_AGENT_ID", "test-agent");
    const calls = [];
    vi.stubGlobal("fetch", vi.fn(async (url, options) => {
      const path = new URL(url).pathname;
      const body = options.body && JSON.parse(options.body);
      calls.push({ path, body });
      if (path.endsWith("/get-signed-url")) return new Response(null, { status: 503 });
      if (path.endsWith("/responses")) return Response.json({ output: [{ content: [{ type: "output_text",
        text: JSON.stringify({ answer: "The shore was near the temple.", hotspot: "shore" }),
      }] }] });
      return new Response("sample audio");
    }));
    const edited = "Where did the shoreline run before reclamation?";
    const response = await post("ask", { ...question, question: edited, provider: "elevenlabs" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      provider: "openai", answer: "The shore was near the temple.", language: "en", hotspot: "shore", archive: null, mime: "audio/mpeg",
      audio: Buffer.from("sample audio").toString("base64"),
    });
    expect(calls.map(({ path }) => path)).toEqual(["/v1/convai/conversation/get-signed-url", "/v1/responses", "/v1/audio/speech"]);
    expect(JSON.parse(calls[1].body.input).question).toBe(edited);
    expect(calls[2].body.input).toBe("The shore was near the temple.");
  });

  it.each([
    ["focus_hotspot", { hotspot_id: "shore" }, "shore", null, undefined, "en"],
    ["show_archive", { archive_id: "c1890" }, null, "c1890", "msa", "ms"],
  ])("handles the ElevenLabs %s tool and packages the spoken reply", async (tool, parameters, hotspot, archive, detectedLanguage, language) => {
    vi.stubEnv("OPENAI_API_KEY", "test-openai-key");
    vi.stubEnv("ELEVENLABS_API_KEY", "test-elevenlabs-key");
    vi.stubEnv("ELEVENLABS_AGENT_ID", "test-agent");
    const answer = language === "ms" ? "Pantai dahulu terletak berhampiran kuil." : "The shore was near the temple. Look toward the steps.";
    const taggedAnswer = language === "ms" ? `[warm] ${answer}` : "[happy] The shore was near the temple. [speaks softly] Look toward the steps.";
    const events = [];
    class AgentSocket extends EventTarget {
      static OPEN = 1;
      readyState = 1;
      constructor() { super(); queueMicrotask(() => this.dispatchEvent(new Event("open"))); }
      message(event) { this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(event) })); }
      send(payload) {
        const event = JSON.parse(payload);
        events.push(event);
        if (event.type === "conversation_initiation_client_data") {
          this.message({ type: "conversation_initiation_metadata", conversation_initiation_metadata_event: { agent_output_audio_format: "pcm_16000" } });
        }
        if (event.type === "user_message") {
          this.message({ type: "client_tool_call", client_tool_call: { tool_call_id: "1", tool_name: tool, parameters } });
          this.message({ type: "audio", audio_event: { audio_base_64: "AAAAAA==" } });
          this.message({ type: "agent_response", agent_response_event: { agent_response: taggedAnswer } });
          this.message({ type: "agent_response_complete" });
        }
      }
      close() { this.readyState = 3; }
    }
    vi.stubGlobal("WebSocket", AgentSocket);
    const vendorFetch = vi.fn(async () => Response.json({ signed_url: "wss://example.test" }));
    vi.stubGlobal("fetch", vendorFetch);
    const response = await post("ask", { ...question, detectedLanguage, archives: [{ id: "c1890", date: "c. 1890", caption: "The temple's street frontage." }], defaultArchive: "c1890" });
    expect(response.status).toBe(200);
    const reply = await response.json();
    expect(reply).toMatchObject({ provider: "elevenlabs", answer, language, hotspot, archive, mime: "audio/wav" });
    expect(Buffer.from(reply.audio, "base64").toString("ascii", 0, 4)).toBe("RIFF");
    expect(vendorFetch).toHaveBeenCalledTimes(1);
    expect(events.find(({ type }) => type === "user_message").text).toBe(question.question);
    expect(events[0].conversation_config_override).toEqual(detectedLanguage ? { agent: { language } } : undefined);
  });

  it("uses the archive selected by OpenAI in preference to a hotspot", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-openai-key");
    vi.stubGlobal("fetch", vi.fn(async (url, options) => {
      if (!url.endsWith("/responses")) return new Response("sample audio");
      const body = JSON.parse(options.body);
      expect(body.text.format.schema.properties.archive.enum).toEqual([null, "c1880", "c1910"]);
      expect(JSON.parse(body.input).defaultArchive).toBe("c1910");
      return Response.json({ output: [{ content: [{ type: "output_text",
        text: JSON.stringify({ answer: "Here is the photograph of the temple.", hotspot: "gopuram", archive: "c1910" }),
      }] }] });
    }));
    const response = await post("ask", {
      siteId: "sri-mariamman-temple", question: "Show me what it looked like back then.", hotspots: ["gopuram"],
      archives: [{ id: "c1880", date: "c. 1880" }, { id: "c1910", date: "c. 1910" }], defaultArchive: "c1910",
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      provider: "openai", hotspot: null, archive: "c1910",
      answer: "This archive photograph is dated around 1910. Here is the photograph of the temple.",
    });
  });

  it("keeps the archive introduction and speech generation in the reply language", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-openai-key");
    const vendor = vi.fn(async (url, options) => {
      const body = JSON.parse(options.body);
      if (url.endsWith("/responses")) {
        expect(body.text.format.schema.properties.language.enum).toEqual(["en", "zh", "ms", "ta"]);
        return Response.json({ output: [{ content: [{ type: "output_text", text: JSON.stringify({
          answer: "这张照片展示了庙宇的屋顶。", language: "zh", hotspot: null, archive: "c1890",
        }) }] }] });
      }
      expect(body.input).toBe("这张档案照片拍摄于约1890年。 这张照片展示了庙宇的屋顶。");
      expect(body.instructions).toContain("Mandarin Chinese");
      return new Response("sample audio");
    });
    vi.stubGlobal("fetch", vendor);
    const response = await post("ask", {
      ...question, question: "我可以看看以前的照片吗？",
      archives: [{ id: "c1890", date: "c. 1890" }], defaultArchive: "c1890",
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ provider: "openai", language: "zh", archive: "c1890" });
    expect(vendor).toHaveBeenCalledTimes(2);
  });
});
