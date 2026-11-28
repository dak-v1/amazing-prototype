import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { AudioLines, Compass, Globe2, Image, MapPin, Mic, Send, Square, Volume2 } from "lucide-react";
import { Button } from "../../components/Button";
import { Sheet } from "../../components/Sheet";
import { LANGUAGE_BY_CODE, STORY_LANGUAGES } from "../../content/languages";
import type { LangCode } from "../../content/types";
import type { TourHotspot } from "./config";
import { askGuide, guideStatus, listenForQuestion, replyAudioUrl, type GuideArchive, type GuideProvider, type GuideTurn } from "./guide-voice";
import "./guide.css";

type Phase = "idle" | "connecting" | "listening" | "finishing" | "review" | "thinking" | "speaking" | "answered";

interface GuideSheetProps {
  siteId: string;
  title: string;
  context: string;
  hotspots: TourHotspot[];
  archives: GuideArchive[];
  defaultArchive: string;
  archiveOpen: boolean;
  accent: string;
  onClose: () => void;
  onHotspot: (id: string) => void;
  onArchive: (id: string) => void;
}

const LEVELS = [0.16, 0.23, 0.37, 0.62, 0.42, 0.81, 0.58, 1, 0.73, 0.5, 0.7, 0.38, 0.51, 0.3, 0.19, 0.12];

function Waveform({ analyser, active }: { analyser: RefObject<AnalyserNode | null>; active: boolean }) {
  const waveform = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active || !waveform.current) return;
    const bars = Array.from(waveform.current.children) as HTMLElement[];
    const data = new Float32Array(512);
    let frame = 0;
    let level = 0;
    function draw() {
      const source = analyser.current;
      if (source) {
        source.getFloatTimeDomainData(data);
        const meanSquare = data.reduce((total, value) => total + value * value, 0) / data.length;
        level = level * 0.67 + Math.min(1, Math.sqrt(meanSquare) * 6) * 0.33;
      }
      const time = performance.now() / 100;
      bars.forEach((bar, index) => {
        const beat = 0.55 + 0.45 * Math.sin(time + index * 0.97);
        bar.style.setProperty("--level", String(0.12 + LEVELS[index] * (0.18 + level * 0.72 * beat)));
      });
      frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      bars.forEach((bar) => bar.style.removeProperty("--level"));
    };
  }, [active, analyser]);
  return <div className="guide-wave" ref={waveform} aria-hidden="true">
    {LEVELS.map((level, index) => <span key={index} style={{ "--idle-height": level } as CSSProperties} />)}
  </div>;
}

export function GuideSheet({ siteId, title, context, hotspots, archives, defaultArchive, archiveOpen, accent, onClose, onHotspot, onArchive }: GuideSheetProps) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [draft, setDraft] = useState("");
  const [history, setHistory] = useState<GuideTurn[]>([]);
  const [lastHotspot, setLastHotspot] = useState<TourHotspot>();
  const [lastArchive, setLastArchive] = useState<GuideArchive>();
  const [provider, setProvider] = useState<GuideProvider>();
  const [error, setError] = useState("");
  const [replyLanguage, setReplyLanguage] = useState<LangCode | "auto">("auto");
  const draftRef = useRef("");
  const detectedLanguage = useRef<string | undefined>(undefined);
  const audioContext = useRef<AudioContext | null>(null);
  const analyser = useRef<AnalyserNode | null>(null);
  const replyAnalyser = useRef<AnalyserNode | null>(null);
  const playback = useRef<HTMLAudioElement | null>(null);
  const audioUrl = useRef("");
  const activeRequest = useRef<AbortController | null>(null);
  const stopListening = useRef<(() => void) | null>(null);
  const retryWithOpenAi = useRef(false);

  useEffect(() => () => {
    activeRequest.current?.abort();
    playback.current?.pause();
    if (audioUrl.current) URL.revokeObjectURL(audioUrl.current);
    void audioContext.current?.close();
  }, []);

  function prepareAudio() {
    if (!audioContext.current) {
      const audio = new Audio();
      audio.preload = "auto";
      audio.onended = () => setPhase("answered");
      audio.onerror = () => {
        setError("The reply audio could not play. You can still read the answer below.");
        setPhase("answered");
      };
      const audioGraph = new AudioContext();
      const meter = audioGraph.createAnalyser();
      meter.fftSize = 512;
      audioGraph.createMediaElementSource(audio).connect(meter).connect(audioGraph.destination);
      audioContext.current = audioGraph;
      replyAnalyser.current = meter;
      playback.current = audio;
    }
    const audio = audioContext.current;
    return audio.resume().then(() => audio);
  }

  function updateDraft(text: string) {
    draftRef.current = text.slice(0, 500);
    setDraft(draftRef.current);
  }

  async function startListening() {
    activeRequest.current?.abort();
    playback.current?.pause();
    const controller = new AbortController();
    activeRequest.current = controller;
    const { signal } = controller;
    updateDraft("");
    detectedLanguage.current = undefined;
    setError("");
    setPhase("connecting");
    let stream: MediaStream | undefined;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser needs HTTPS or localhost to use the microphone.");
      const audio = await prepareAudio();
      const configured = await guideStatus(signal);
      const status = retryWithOpenAi.current && configured.openAiFallback ? { ...configured, provider: "openai" as const } : configured;
      if (!status.provider) throw new Error("The voice guide is unavailable here.");
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
      const mic = stream;
      signal.throwIfAborted();
      const micSource = audio.createMediaStreamSource(mic);
      const micMeter = audio.createAnalyser();
      micMeter.fftSize = 512;
      micSource.connect(micMeter);
      analyser.current = micMeter;
      let timer: number | undefined;
      let settled = false;
      const cleanUp = () => {
        clearTimeout(timer);
        micSource.disconnect();
        mic.getTracks().forEach((track) => track.stop());
      };
      signal.addEventListener("abort", cleanUp, { once: true });
      function review(message?: string) {
        if (settled || signal.aborted) return;
        settled = true;
        controller.abort();
        stopListening.current = null;
        if (message) setError(message);
        if (!draftRef.current.trim()) {
          setPhase(history.length ? "answered" : "idle");
          if (!message) setError("No speech came through. Tap the mic and try again.");
        } else setPhase("review");
      }
      let captureProvider: GuideProvider | undefined;
      const capture = await listenForQuestion(mic, audio, status, replyLanguage === "auto" ? undefined : replyLanguage, signal, (text, final, language) => {
        if (typeof language === "string") detectedLanguage.current = language;
        if (typeof text === "string" && text.trim()) updateDraft(text);
        if (final) review();
      }, (message) => {
        if (captureProvider === "elevenlabs" && status.openAiFallback) {
          retryWithOpenAi.current = true;
          setProvider("openai");
        }
        review(message);
      });
      signal.throwIfAborted();
      captureProvider = capture.provider;
      setProvider(capture.provider);
      setPhase("listening");
      stopListening.current = () => {
        clearTimeout(timer);
        setPhase("finishing");
        capture.finish();
        timer = window.setTimeout(() => review(draftRef.current.trim() ? undefined : "No speech came through. Tap the mic and try again."), 5200);
      };
      timer = window.setTimeout(() => stopListening.current?.(), 36000);
    } catch (failure) {
      stream?.getTracks().forEach((track) => track.stop());
      if (signal.aborted) return;
      controller.abort();
      setPhase(history.length ? "answered" : "idle");
      setError(failure instanceof DOMException && failure.name === "NotAllowedError"
        ? "Allow microphone access in your browser, then try again."
        : failure instanceof Error ? failure.message : "The microphone could not start.");
    }
  }

  async function playAnswer() {
    if (!playback.current || !audioUrl.current) return;
    await prepareAudio();
    analyser.current = replyAnalyser.current;
    playback.current.currentTime = 0;
    await playback.current.play();
    setPhase("speaking");
  }

  async function sendQuestion() {
    const question = draftRef.current.trim();
    if (!question || !provider) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setPhase("thinking");
    setError("");
    try {
      await prepareAudio();
      const reply = await askGuide({
        siteId, context, question, history, provider, archives, defaultArchive,
        replyLanguage: replyLanguage === "auto" ? undefined : replyLanguage,
        detectedLanguage: detectedLanguage.current,
        hotspots: hotspots.map(({ id }) => id),
      }, controller.signal);
      controller.signal.throwIfAborted();
      setProvider(reply.provider);
      setHistory((turns) => [...turns.slice(-2), { question, answer: reply.answer, language: reply.language }]);
      const point = hotspots.find(({ id }) => id === reply.hotspot);
      const photo = archives.find(({ id }) => id === reply.archive);
      setLastArchive(photo);
      setLastHotspot(photo ? undefined : point);
      if (photo) onArchive(photo.id);
      else if (point) onHotspot(point.id);
      if (audioUrl.current) URL.revokeObjectURL(audioUrl.current);
      audioUrl.current = replyAudioUrl(reply);
      if (playback.current) playback.current.src = audioUrl.current;
      updateDraft("");
      setPhase("answered");
      try { await playAnswer(); }
      catch { if (!controller.signal.aborted) setError("Tap Play reply to hear the guide."); }
    } catch (failure) {
      if (controller.signal.aborted) return;
      setPhase("review");
      setError(failure instanceof Error ? failure.message : "The guide could not answer just now.");
    }
  }

  const latest = history.at(-1);
  const answerLanguage = latest ? LANGUAGE_BY_CODE.get(latest.language) : undefined;
  const listening = phase === "listening";
  const speaking = phase === "speaking";
  const status = {
    idle: "Ready when you are", connecting: "Connecting microphone", listening: "Listening",
    finishing: "Finishing transcript", review: "Review your question", thinking: "Finding an answer",
    speaking: "Guide speaking", answered: "Ready for a follow-up",
  }[phase];
  return <Sheet open onClose={onClose} title="Ask the guide" closeLabel="Close voice guide" className={archiveOpen ? "tour-guide tour-guide--archive" : "tour-guide"}>
    <div className={`guide-body guide-body--${accent}`}>
      <div className="guide-meta">
        <div className="guide-context"><Compass size={15} /> <span>{title}</span></div>
        <label className="guide-language" title="Auto matches the language of your question">
          <Globe2 size={15} aria-hidden="true" />
          <span className="visually-hidden">Guide language</span>
          <select value={replyLanguage} disabled={!(phase === "idle" || phase === "review" || phase === "answered")}
            onChange={(event) => setReplyLanguage(event.target.value as LangCode | "auto")}>
            <option value="auto">Auto</option>
            {STORY_LANGUAGES.map(({ code, label, bcp47 }) => <option key={code} value={code} lang={bcp47}>{label}</option>)}
          </select>
        </label>
      </div>
      <div className={`guide-voice guide-voice--${phase}`}>
        <Waveform analyser={analyser} active={listening || speaking} />
        <div className="guide-status" role="status"><span />{status}</div>
      </div>

      {(phase === "listening" || phase === "finishing") && <div className="guide-transcript">
        <span>You’re saying</span>
        <p>{draft || "Your words will appear here as you speak."}</p>
      </div>}
      {(phase === "review" || phase === "thinking") && <label className="guide-review">
        <span>Your question</span>
        <textarea value={draft} onChange={(event) => { detectedLanguage.current = undefined; updateDraft(event.target.value); }} maxLength={500} rows={2} readOnly={phase !== "review"} />
      </label>}
      {latest && (speaking || phase === "answered") && <article className="guide-reply">
        <p className="guide-question">{latest.question}</p>
        <p lang={answerLanguage?.bcp47}>{latest.answer}</p>
        {lastHotspot && <button type="button" className="guide-place" onClick={() => { onHotspot(lastHotspot.id); onClose(); }}>
          <MapPin size={15} /> Show {lastHotspot.label}
        </button>}
        {lastArchive && <button type="button" className="guide-place" onClick={() => { onArchive(lastArchive.id); onClose(); }}>
          <Image size={15} /> View archive photo · {lastArchive.date}
        </button>}
      </article>}
      {phase === "idle" && <p className="guide-hint">Ask about the landmark, something you see in the scene, or a detail from the story.</p>}
      {error && <p className="guide-error" role="alert">{error}</p>}

      <div className="guide-actions">
        {(phase === "idle" || phase === "answered") && <Button icon={<Mic size={17} />} onClick={() => void startListening()}>{latest ? "Ask a follow-up" : "Tap to speak"}</Button>}
        {listening && <Button icon={<Square size={15} fill="currentColor" />} onClick={() => stopListening.current?.()}>Done speaking</Button>}
        {phase === "review" && <>
          <Button variant="secondary" icon={<Mic size={16} />} onClick={() => void startListening()}>Record again</Button>
          <Button disabled={!draft.trim()} icon={<Send size={15} />} onClick={() => void sendQuestion()}>Ask</Button>
        </>}
        {speaking && <Button variant="secondary" icon={<Square size={15} />} onClick={() => { playback.current?.pause(); setPhase("answered"); }}>Stop reply</Button>}
        {phase === "answered" && audioUrl.current && <Button variant="secondary" icon={<Volume2 size={17} />} onClick={() => void playAnswer().catch(() => setError("The reply audio could not play."))}>Play reply</Button>}
      </div>
      {provider && <p className="guide-provider">
        <AudioLines size={14} /> {provider === "elevenlabs" ? "ElevenLabs" : "OpenAI"} voice guide
        {answerLanguage && (speaking || phase === "answered") && <span lang={answerLanguage.bcp47}>· {answerLanguage.label}</span>}
      </p>}
    </div>
  </Sheet>;
}
