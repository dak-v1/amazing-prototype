import { useEffect, useRef, useState } from "react";
import { Headphones, Pause, Play, RotateCcw } from "lucide-react";
import { Button, IconButton } from "../../components/Button";
import { guestToken } from "../../services/memories";

// The slider reads oldest to newest. The tour starts at Now and walks backward.
export const TIMELINE_YEARS = [1950, 1990, 2010] as const;
const labels = [...TIMELINE_YEARS, "Now"];
const chapterKeys = ["y1950", "y1990", "y2010", "now"];
const now = labels.length - 1;
type Clip = { text: string; audio: string };
type Tour = { provider: "elevenlabs" | "openai"; clips: Clip[] };

async function smallJpeg(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 640 / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser couldn’t prepare the images for narration.");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const jpeg = canvas.toDataURL("image/jpeg", 0.72);
  return jpeg.length <= 150_000 ? jpeg : canvas.toDataURL("image/jpeg", 0.45);
}

async function prepareTour(urls: string[], signal: AbortSignal): Promise<Tour> {
  const images = await Promise.all(urls.map(smallJpeg));
  signal.throwIfAborted();
  const body = JSON.stringify({ images: Object.fromEntries(chapterKeys.map((key, index) => [key, images[index]])) });
  const send = (token: string) => fetch("/api/now/narrate", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-heirloom-guest": token },
    body,
    signal,
  });
  let response = await send(await guestToken());
  if (response.status === 401 && !signal.aborted) response = await send(await guestToken(true));
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || "Narration couldn’t be prepared. Try again.");
  if (!Array.isArray(data?.clips) || data.clips.length !== labels.length ||
      data.clips.some((clip: Clip) => !clip?.text || !clip.audio)) throw new Error("The narrated tour is incomplete.");
  return { provider: data.provider, clips: data.clips.reverse() };
}

export function TimelinePlayer({ urls, position, onPosition }: {
  urls: (string | undefined)[];
  position: number;
  onPosition: (position: number) => void;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const request = useRef<AbortController | null>(null);
  const loadedPosition = useRef<number | null>(null);
  const playAttempt = useRef(0);
  const [tour, setTour] = useState<Tour | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState("");
  const readyCount = urls.slice(0, now).filter(Boolean).length;

  useEffect(() => {
    const player = audio.current;
    return () => {
      request.current?.abort();
      playAttempt.current++;
      player?.pause();
      player?.removeAttribute("src");
      player?.load();
    };
  }, []);

  function playChapter(prepared: Tour, chapter: number, restart = false) {
    const player = audio.current;
    if (!player) return;
    const attempt = ++playAttempt.current;
    setError("");
    setEnded(false);
    onPosition(chapter);
    if (loadedPosition.current !== chapter) {
      player.src = `data:audio/mpeg;base64,${prepared.clips[chapter].audio}`;
      loadedPosition.current = chapter;
    } else if (restart || player.ended) {
      player.currentTime = 0;
    }
    void player.play().catch((cause) => {
      if (playAttempt.current !== attempt) return;
      setPlaying(false);
      setError(cause?.name === "NotAllowedError" ? "Tour ready. Press Play to listen." : "Audio couldn’t start. Press Play to try again.");
    });
  }

  function pause() {
    playAttempt.current++;
    audio.current?.pause();
    setPlaying(false);
  }

  function select(chapter: number) {
    if (chapter === position) return;
    pause();
    loadedPosition.current = null;
    setEnded(false);
    setError("");
    onPosition(chapter);
  }

  async function start() {
    if (tour) {
      playChapter(tour, ended ? now : position, ended);
      return;
    }
    if (request.current || !urls.every((url): url is string => Boolean(url))) return;
    const controller = new AbortController();
    request.current = controller;
    setPreparing(true);
    setError("");
    onPosition(now);
    try {
      const prepared = await prepareTour(urls, controller.signal);
      if (controller.signal.aborted) return;
      setTour(prepared);
      playChapter(prepared, now);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Narration couldn’t be prepared.");
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setPreparing(false);
    }
  }

  function advance() {
    const chapter = loadedPosition.current;
    if (tour && chapter !== null && chapter > 0) playChapter(tour, chapter - 1, true);
    else {
      setPlaying(false);
      setEnded(true);
    }
  }

  return <>
    <div className="time-camera__timeline">
      <div className="time-camera__timeline-head">
        <label htmlFor="time-camera-year">Timeline</label>
        <span role="status">{readyCount} of {now} eras ready</span>
      </div>
      <input id="time-camera-year" type="range" min={0} max={now} step={1} value={position}
        aria-valuetext={String(labels[position])} onChange={(event) => select(event.currentTarget.valueAsNumber)} />
      <div className="time-camera__years">
        {labels.map((label, index) => <button key={label} type="button" aria-pressed={position === index}
          onClick={() => select(index)}>{label}</button>)}
      </div>
    </div>
    <section className="time-camera__narration" aria-label="Narrated timeline">
      <audio ref={audio} preload="auto" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={advance} />
      <div className="time-camera__narration-controls">
        <Headphones size={20} aria-hidden="true" />
        <div>
          <strong>Narrated timeline</strong>
          <span>{preparing ? "Preparing the audio tour…" : tour ? (tour.provider === "elevenlabs" ? "ElevenLabs voice" : "OpenAI voice") :
            readyCount === now ? "Now → 2010 → 1990 → 1950" : "Available when all three views are ready"}</span>
        </div>
        {tour && <IconButton label="Restart tour from Now" variant="dark" onClick={() => playChapter(tour, now, true)}><RotateCcw size={16} /></IconButton>}
        <Button size="sm" disabled={readyCount !== now || preparing}
          icon={playing ? <Pause size={16} /> : <Play size={16} />}
          onClick={playing ? pause : () => void start()}>{playing ? "Pause" : ended ? "Replay" : "Play tour"}</Button>
      </div>
      {error && <p className="time-camera__narration-status" role="status">{error}</p>}
      {tour && <p className="time-camera__narration-text" aria-live="polite">{tour.clips[position].text}</p>}
    </section>
  </>;
}
