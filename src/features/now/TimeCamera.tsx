import { useCallback, useEffect, useRef, useState } from "react";
import { Archive, ArrowLeft, Camera, ImagePlus, RotateCcw, Sparkles } from "lucide-react";
import { useNavigate } from "react-router";
import { Button, IconButton } from "../../components/Button";
import { guestToken } from "../../services/memories";
import { TimelinePlayer, TIMELINE_YEARS as YEARS } from "./TimelinePlayer";
import "./time-camera.css";

type Year = typeof YEARS[number];
type Frame = { status: "waiting" | "working" } | { status: "ready"; url: string } | { status: "error"; message: string };

async function makePhoto(source: CanvasImageSource, width: number, height: number) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1200 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("This browser could not prepare the photo.");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const photo = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!photo || photo.type !== "image/jpeg" || photo.size > 1_500_000) throw new Error("This photo could not be prepared. Try another photo.");
  return photo;
}

async function reimagine(photo: Blob, year: Year, signal: AbortSignal) {
  const send = (token: string) => fetch(`/api/now/reimagine/${year}`, {
    method: "POST",
    headers: { "Content-Type": "image/jpeg", "x-heirloom-guest": token },
    body: photo,
    signal,
  });
  let response = await send(await guestToken());
  if (response.status === 401 && !signal.aborted) response = await send(await guestToken(true));
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error || "The reconstruction did not finish. Try again.");
  }
  const image = await response.blob();
  if (image.type !== "image/jpeg" || !image.size) throw new Error("No reconstruction was returned. Try again.");
  return image;
}

export function TimeCamera({ onOpenArchive }: { onOpenArchive: () => void }) {
  const navigate = useNavigate();
  const video = useRef<HTMLVideoElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const cameraRequest = useRef(0);
  const photoRequest = useRef(0);
  const generation = useRef<AbortController | null>(null);
  const imageUrls = useRef(new Set<string>());
  const [camera, setCamera] = useState<"idle" | "opening" | "ready">("idle");
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState("");
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [frames, setFrames] = useState<Partial<Record<Year, Frame>>>({});
  const [position, setPosition] = useState<number>(YEARS.length);
  const [busy, setBusy] = useState(false);

  const stopCamera = useCallback(() => {
    cameraRequest.current++;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
  }, []);

  const startCamera = useCallback(async () => {
    stopCamera();
    const request = cameraRequest.current;
    setError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamera("idle");
      setError("Live camera needs HTTPS or localhost. You can choose a photo instead.");
      return;
    }
    setCamera("opening");
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 960 } },
      });
      if (request !== cameraRequest.current || !video.current) {
        nextStream.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = nextStream;
      video.current.srcObject = nextStream;
      // A stream can resolve before its first usable frame.
      await video.current.play();
      if (request === cameraRequest.current) setCamera("ready");
    } catch {
      if (request !== cameraRequest.current) return;
      stopCamera();
      setCamera("idle");
      setError("Couldn’t open the camera. Check your browser permissions or choose a photo instead.");
    }
  }, [stopCamera]);

  useEffect(() => {
    document.title = "Now · Heirloom";
    const timer = window.setTimeout(() => void startCamera(), 0);
    return () => {
      window.clearTimeout(timer);
      stopCamera();
      photoRequest.current++;
      generation.current?.abort();
      imageUrls.current.forEach((url) => URL.revokeObjectURL(url));
      imageUrls.current.clear();
    };
  }, [startCamera, stopCamera]);

  async function preparePhoto(read: () => Promise<Blob>) {
    const request = ++photoRequest.current;
    setPreparing(true);
    setError("");
    try {
      const blob = await read();
      if (request !== photoRequest.current) return;
      const url = URL.createObjectURL(blob);
      imageUrls.current.add(url);
      setPhoto({ blob, url });
      stopCamera();
      setCamera("idle");
    } catch (cause) {
      if (request === photoRequest.current) setError(cause instanceof Error ? cause.message : "Couldn’t use that photo. Try another.");
    } finally {
      if (request === photoRequest.current) setPreparing(false);
    }
  }

  function capture() {
    const source = video.current;
    if (!source?.videoWidth || !source.videoHeight) return;
    void preparePhoto(() => makePhoto(source, source.videoWidth, source.videoHeight));
  }

  function upload(file: File) {
    void preparePhoto(async () => {
      const source = await createImageBitmap(file).catch(() => { throw new Error("Couldn’t read that photo. Try a JPEG or PNG."); });
      try {
        return await makePhoto(source, source.width, source.height);
      } finally {
        source.close();
      }
    });
  }

  function retake() {
    generation.current?.abort();
    generation.current = null;
    imageUrls.current.forEach((url) => URL.revokeObjectURL(url));
    imageUrls.current.clear();
    setBusy(false);
    setPhoto(null);
    setFrames({});
    setPosition(YEARS.length);
    void startCamera();
  }

  async function generate(years: readonly Year[]) {
    if (!photo || generation.current) return;
    const controller = new AbortController();
    generation.current = controller;
    setBusy(true);
    setPosition(YEARS.indexOf(years[0]));
    setFrames((current) => ({ ...current, ...Object.fromEntries(years.map((year) => [year, { status: "waiting" }])) }));
    try {
      for (const year of years) {
        if (controller.signal.aborted) break;
        setFrames((current) => ({ ...current, [year]: { status: "working" } }));
        try {
          const result = await reimagine(photo.blob, year, controller.signal);
          if (controller.signal.aborted) break;
          const url = URL.createObjectURL(result);
          imageUrls.current.add(url);
          setFrames((current) => ({ ...current, [year]: { status: "ready", url } }));
        } catch (cause) {
          if (controller.signal.aborted) break;
          setFrames((current) => ({ ...current, [year]: {
            status: "error",
            message: cause instanceof Error ? cause.message : "Couldn’t generate this year.",
          } }));
        }
      }
    } finally {
      if (generation.current === controller) {
        generation.current = null;
        setBusy(false);
      }
    }
  }

  const year = position === YEARS.length ? undefined : YEARS[position];
  const frame = year ? frames[year] : undefined;
  const frameLabel = year ? String(year) : "Now";
  const image = year ? (frame?.status === "ready" ? frame.url : null) : photo?.url;
  const timelineUrls = YEARS.map((item) => {
    const result = frames[item];
    return result?.status === "ready" ? result.url : undefined;
  });
  const started = Object.keys(frames).length > 0;

  return <div className="page time-camera">
    <header className="time-camera__header">
      <IconButton label="Back to home" onClick={() => navigate("/")}><ArrowLeft size={21} /></IconButton>
      <h1>Time Camera</h1>
      <Button variant="secondary" size="sm" icon={<Archive size={16} />} onClick={onOpenArchive}>Site archives</Button>
    </header>
    <section className="time-camera__view" aria-label="Camera and timeline">
      <figure className={`time-camera__stage${!photo && camera === "ready" ? " is-live" : ""}`}>
        {!photo && <video ref={video} autoPlay muted playsInline aria-label="Live camera preview" />}
        {image && <img src={image} alt={year ? `AI reconstruction of your photo around ${year}` : "Your present-day photo"} />}
        {!image && (photo || camera !== "ready") && <div className="time-camera__placeholder">
          {frame?.status === "working" ? <span className="time-camera__spinner" aria-hidden="true" /> : year ? <Sparkles size={30} /> : <Camera size={34} />}
          <p>{frame?.status === "working" ? `Reimagining ${year}…` : frame?.status === "waiting" ? `${year} is in the queue` : frame?.status === "error" ? `Couldn’t create ${year}` : camera === "opening" ? "Opening camera…" : "Open the camera to get started"}</p>
          {frame?.status === "error" && <small role="status">{frame.message}</small>}
        </div>}
        {!photo && camera === "ready" && <div className="time-camera__reticle" aria-hidden="true"><i /><i /><i /><i /></div>}
        <figcaption><span>{frameLabel}</span>{year ? "AI reconstruction" : photo ? "Original photo" : camera === "ready" ? "Live camera" : "Camera preview"}</figcaption>
      </figure>
      <div className="time-camera__panel">
        {photo ? <>
          {started && <TimelinePlayer urls={[...timelineUrls, photo.url]} position={position} onPosition={setPosition} />}
          <div className="time-camera__actions">
            <Button variant="secondary" icon={<RotateCcw size={17} />} onClick={retake}>Take another photo</Button>
            {!started && <Button icon={<Sparkles size={17} />} onClick={() => void generate([...YEARS].reverse())}>Generate timeline</Button>}
            {year && frame?.status === "error" && <Button icon={<RotateCcw size={17} />} disabled={busy} onClick={() => void generate([year])}>Retry {year}</Button>}
          </div>
          <p className="time-camera__note">{started ? "Past views are AI interpretations. Use the site archives for historical photographs." : "Generate sends your photo to OpenAI to create views of 2010, 1990 and 1950."}</p>
        </> : <>
          <div className="time-camera__actions">
            {camera === "ready"
              ? <Button icon={<Camera size={18} />} onClick={capture} disabled={preparing}>{preparing ? "Preparing photo…" : "Snap photo"}</Button>
              : <Button icon={<Camera size={18} />} onClick={() => void startCamera()} disabled={camera === "opening" || preparing}>Open camera</Button>}
            <Button variant="secondary" icon={<ImagePlus size={17} />} onClick={() => fileInput.current?.click()} disabled={preparing}>Choose photo</Button>
            <input ref={fileInput} type="file" accept="image/*" hidden onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) upload(file);
            }} />
          </div>
          {error && <p className="time-camera__note" role="status">{error}</p>}
        </>}
      </div>
    </section>
  </div>;
}
