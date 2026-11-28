import { guestToken } from "../../services/memories";
import type { LangCode } from "../../content/types";

export type GuideProvider = "elevenlabs" | "openai";
export interface GuideStatus { provider: GuideProvider | null; openAiFallback: boolean }
export interface GuideTurn { question: string; answer: string; language: LangCode }
export interface GuideReply { provider: GuideProvider; answer: string; language: LangCode; audio: string; mime: string; hotspot: string | null; archive: string | null }
export interface GuideArchive { id: string; date: string; caption: string }
export interface GuideInput {
  siteId: string;
  context: string;
  hotspots: string[];
  archives: GuideArchive[];
  defaultArchive: string;
  history: GuideTurn[];
  question: string;
  provider: GuideProvider;
  replyLanguage?: LangCode;
  detectedLanguage?: string;
}

export async function guideStatus(signal: AbortSignal): Promise<GuideStatus> {
  const result = await fetch("/api/guide/status", { signal });
  if (!result.ok) throw new Error("The voice guide is currently unavailable.");
  return result.json();
}

async function guideRequest<T>(path: string, body: object, signal: AbortSignal): Promise<T> {
  const send = (token: string) => fetch("/api/guide/" + path, {
    method: "POST", signal,
    headers: { "Content-Type": "application/json", "x-heirloom-guest": token },
    body: JSON.stringify(body),
  });
  let response = await send(await guestToken());
  if (response.status === 401) response = await send(await guestToken(true));
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "The voice guide is currently unavailable.");
  return data as T;
}

export const askGuide = (input: GuideInput, signal: AbortSignal) => guideRequest<GuideReply>("ask", input, signal);

interface Listening {
  finish(): void;
  close(): void;
  ready: Promise<void>;
}
interface Capture extends Listening { provider: GuideProvider }
type LiveText = (text: string, final?: boolean, language?: string) => void;
type ListenError = (message: string) => void;

export async function listenForQuestion(
  stream: MediaStream, context: AudioContext, status: GuideStatus, language: LangCode | undefined, signal: AbortSignal, onText: LiveText, onError: ListenError,
): Promise<Capture> {
  async function connect(provider: GuideProvider) {
    const listening = provider === "elevenlabs"
      ? await connectScribe(stream, context, language, signal, onText, onError)
      : await connectOpenAi(stream, language, signal, onText, onError);
    try {
      await listening.ready;
      signal.throwIfAborted();
      return { ...listening, provider };
    } catch (error) {
      listening.close();
      throw error;
    }
  }
  if (status.provider === "elevenlabs") {
    try { return await connect("elevenlabs"); }
    catch (error) {
      if (!status.openAiFallback || signal.aborted) throw error;
    }
  }
  if (status.openAiFallback) return connect("openai");
  throw new Error("The voice guide is currently unavailable.");
}

function connectionReady(signal: AbortSignal) {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const ready = new Promise<void>((accept, fail) => { resolve = accept; reject = fail; });
  const expire = () => reject(new Error("The live transcription connection timed out."));
  const timer = window.setTimeout(expire, 10000);
  const abort = () => reject(new Error("Listening was cancelled."));
  signal.addEventListener("abort", abort, { once: true });
  if (signal.aborted) abort();
  void ready.finally(() => {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }).catch(() => {});
  return { ready, resolve, reject };
}

async function connectScribe(
  stream: MediaStream, context: AudioContext, language: LangCode | undefined, signal: AbortSignal, onText: LiveText, onError: ListenError,
): Promise<Listening> {
  const [{ token }] = await Promise.all([
    guideRequest<{ token: string }>("scribe", {}, signal),
    context.audioWorklet.addModule("/guide-microphone.js"),
  ]);
  signal.throwIfAborted();
  const url = new URL("wss://api.elevenlabs.io/v1/speech-to-text/realtime");
  const params = new URLSearchParams({
    model_id: "scribe_v3_live", token, audio_format: "pcm_16000", commit_strategy: "manual", include_language_detection: "true",
  });
  if (language) params.set("language_code", language);
  else params.set("multilang_mode", "true");
  url.search = params.toString();
  const socket = new WebSocket(url);
  const node = new AudioWorkletNode(context, "guide-microphone");
  const source = context.createMediaStreamSource(stream);
  const muted = context.createGain();
  muted.gain.value = 0;
  const state = connectionReady(signal);
  let connected = false;
  let closed = false;
  let finalTimer: number | undefined;
  const fail = () => {
    if (closed) return;
    if (connected) onError("ElevenLabs stopped listening. Review your transcript or try again.");
    else state.reject(new Error("ElevenLabs listening could not connect."));
  };
  const send = (bytes: string, commit: boolean) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ message_type: "input_audio_chunk", audio_base_64: bytes, sample_rate: 16000, commit }));
  };
  node.port.onmessage = ({ data }: MessageEvent<{ type: string; audio?: ArrayBuffer }>) => {
    if (data.type === "flushed") send("", true);
    else if (data.audio) send(btoa(String.fromCharCode(...new Uint8Array(data.audio))), false);
  };
  socket.addEventListener("message", ({ data }) => {
    const event = JSON.parse(data);
    if (event.message_type === "session_started") {
      source.connect(node).connect(muted).connect(context.destination);
      connected = true;
      state.resolve();
    } else if (event.message_type === "partial_transcript") {
      onText(event.text, false, event.language_code);
    } else if (event.message_type === "committed_transcript") {
      // Detection arrives in a separate event immediately after the committed text.
      onText(event.text);
      clearTimeout(finalTimer);
      finalTimer = window.setTimeout(() => onText(event.text, true), 550);
    } else if (event.message_type === "committed_transcript_with_timestamps") {
      clearTimeout(finalTimer);
      onText(event.text, true, event.language_code);
    } else if (/error|exceeded|throttled|invalid_request|unaccepted_terms|rate_limited/.test(event.message_type)) fail();
  });
  socket.addEventListener("error", fail);
  socket.addEventListener("close", fail);
  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(finalTimer);
    signal.removeEventListener("abort", close);
    node.port.close();
    source.disconnect();
    node.disconnect();
    muted.disconnect();
    socket.close();
  };
  signal.addEventListener("abort", close, { once: true });
  return {
    ready: state.ready, close,
    finish: () => {
      source.disconnect();
      node.port.postMessage("flush");
    },
  };
}

async function connectOpenAi(stream: MediaStream, language: LangCode | undefined, signal: AbortSignal, onText: LiveText, onError: ListenError): Promise<Listening> {
  const peer = new RTCPeerConnection();
  const channel = peer.createDataChannel("oai-events");
  const state = connectionReady(signal);
  let connected = false;
  let closed = false;
  let current = "";
  let commitTimer: number | undefined;
  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(commitTimer);
    signal.removeEventListener("abort", close);
    channel.close();
    peer.close();
  };
  signal.addEventListener("abort", close, { once: true });
  const fail = (message: string) => {
    if (closed) return;
    if (connected) onError(message);
    else state.reject(new Error(message));
  };
  channel.addEventListener("open", () => {
    connected = true;
    state.resolve();
  });
  channel.addEventListener("message", ({ data }) => {
    const event = JSON.parse(data);
    switch (event.type) {
      case "conversation.item.input_audio_transcription.delta":
        current += event.delta;
        onText(current);
        break;
      case "conversation.item.input_audio_transcription.completed":
        onText(event.transcript || current, true, event.language_code ?? event.language);
        break;
      case "conversation.item.input_audio_transcription.failed":
      case "error":
        fail("OpenAI could not finish transcribing. Review your transcript or try again.");
        break;
    }
  });
  peer.addEventListener("connectionstatechange", () => {
    if (peer.connectionState === "failed" || peer.connectionState === "disconnected") fail("OpenAI stopped listening. Review your transcript or try again.");
  });
  try {
    for (const track of stream.getAudioTracks()) peer.addTrack(track, stream);
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    const { sdp } = await guideRequest<{ sdp: string }>("listen", { sdp: offer.sdp, language }, signal);
    await peer.setRemoteDescription({ type: "answer", sdp });
  } catch (error) {
    close();
    state.reject(new Error("OpenAI listening could not connect."));
    throw error;
  }
  return {
    close, ready: state.ready,
    finish: () => {
      for (const track of stream.getAudioTracks()) track.enabled = false;
      // Allow the final WebRTC audio packets to reach the provider before committing the turn.
      commitTimer = window.setTimeout(() => {
        if (channel.readyState === "open") channel.send(JSON.stringify({ type: "input_audio_buffer.commit" }));
      }, 220);
    },
  };
}

export function replyAudioUrl(reply: GuideReply) {
  const bytes = Uint8Array.from(atob(reply.audio), (character) => character.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: reply.mime }));
}
