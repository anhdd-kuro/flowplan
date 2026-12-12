"use client";
// The device check before joining a call (members: modules/calls/ui/
// pre-join.tsx; guests: the guest page, modules/scheduling/ui/
// guest-meeting.tsx): the camera's picture while "Kamera" is on, the
// microphone's level, the camera, microphone and speaker to use (the
// helpers of ./media.ts), a test sound on the speaker – and how to join:
// with or without microphone and camera. The documented default stays:
// muted with the camera off.
//
// `remember`: the choice is kept for the next call on this device (the
// browser's storage – flowplan-call-join and the call's device choice).
// A guest's page keeps nothing (remember false).
//
// Everything opened here stops when it unmounts: the call opens its own
// microphone and camera with the choice.
import { useEffect, useRef, useState } from "react";
import { Microphone, MicrophoneSlash, SpeakerHigh, VideoCamera, VideoCameraSlash } from "@phosphor-icons/react";
import { JOIN_DEFAULT, JOIN_KEY, audioLevel, litBars, parseJoinMedia } from "@/modules/calls/prejoin";
import { useT } from "@/modules/i18n/ui/i18n";
import { cn } from "@/modules/ui/cn";
import { SettingsDisclosure, SettingsGroup, SettingsRow } from "@/modules/settings-kit/ui/settings-dialog";
import type { JoinStart } from "./call-session";
import { listDevices, outputSelectable, readDeviceChoice, writeDeviceChoice, type Device, type DeviceChoice } from "./media";
import "@/modules/calls/ui/device-check.css";

// A join switch on the camera's picture (dark in both themes; dc-toggle: the
// hook of specs), red while it is off.
const TOGGLE = cn(
  "dc-toggle inline-flex min-h-9 items-center gap-1.5 rounded-control border border-dc-toggle-edge bg-dc-toggle px-3.5 py-1.5 text-md font-medium whitespace-nowrap text-white backdrop-call",
  "data-[on=false]:border-transparent data-[on=false]:bg-dc-toggle-off hover:brightness-call focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white",
);
const BARS = 12;
const METER_MS = 80;

// What the check starts with: the last choice on this device, or the default.
export function initialJoinStart(remember: boolean): JoinStart {
  if (!remember) return { ...JOIN_DEFAULT, choice: {} };
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(JOIN_KEY);
  } catch {}
  return { ...parseJoinMedia(stored), choice: readDeviceChoice() };
}
function keep(value: JoinStart) {
  try {
    localStorage.setItem(JOIN_KEY, JSON.stringify({ mic: value.mic, cam: value.cam }));
  } catch {}
  writeDeviceChoice(value.choice ?? {});
}

const stop = (stream: MediaStream | null) => stream?.getTracks().forEach((track) => track.stop());

// A test sound on the chosen speaker: three short rising notes.
async function testSound(sink: string | undefined) {
  const Audio = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Audio) return;
  const ctx = new Audio();
  try {
    const withSink = ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    if (sink && typeof withSink.setSinkId === "function") await withSink.setSinkId(sink).catch(() => {});
    if (ctx.state === "suspended") await ctx.resume().catch(() => {});
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((frequency, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = frequency;
      const at = ctx.currentTime + i * 0.18;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.18, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.32);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.34);
    });
    window.setTimeout(() => void ctx.close().catch(() => {}), 1200);
  } catch {
    void ctx.close().catch(() => {});
  }
}

export function DeviceCheck({ value, onChange, remember, name }: { value: JoinStart; onChange: (value: JoinStart) => void; remember: boolean; name: string }) {
  const t = useT();
  const [devices, setDevices] = useState<Device[]>([]);
  const [micError, setMicError] = useState(false);
  const [camError, setCamError] = useState(false);
  const [level, setLevel] = useState(0);
  const [preview, setPreview] = useState<MediaStream | null>(null);
  const [testing, setTesting] = useState(false);
  const video = useRef<HTMLVideoElement | null>(null);
  const choice: DeviceChoice = value.choice ?? {};
  const update = (next: JoinStart) => {
    if (remember) keep(next);
    onChange(next);
  };
  const pick = (kind: keyof DeviceChoice, id: string) => update({ ...value, choice: { ...choice, [kind]: id || undefined } });

  // The devices (with names once a microphone or camera was allowed).
  useEffect(() => {
    let live = true;
    const load = () => void listDevices().then((list) => live && setDevices(list), () => {});
    load();
    navigator.mediaDevices?.addEventListener?.("devicechange", load);
    return () => {
      live = false;
      navigator.mediaDevices?.removeEventListener?.("devicechange", load);
    };
  }, []);

  // The microphone's level, whether one joins with it or not.
  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) return void setMicError(true);
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let timer = 0;
    let live = true;
    void navigator.mediaDevices
      .getUserMedia({ audio: { ...(choice.audioinput ? { deviceId: { exact: choice.audioinput } } : {}), echoCancellation: true, noiseSuppression: true } })
      .then((s) => {
        if (!live) return stop(s);
        stream = s;
        setMicError(false);
        void listDevices().then((list) => live && setDevices(list), () => {});
        const Audio = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Audio) return;
        ctx = new Audio();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        ctx.createMediaStreamSource(s).connect(analyser);
        const samples = new Uint8Array(analyser.fftSize);
        timer = window.setInterval(() => {
          analyser.getByteTimeDomainData(samples);
          setLevel(audioLevel(samples));
        }, METER_MS);
      })
      .catch(() => live && setMicError(true));
    return () => {
      live = false;
      window.clearInterval(timer);
      stop(stream);
      void ctx?.close().catch(() => {});
      setLevel(0);
    };
  }, [choice.audioinput]);

  // The camera's picture while "Kamera" is on.
  useEffect(() => {
    if (!value.cam) return void setPreview(null);
    if (!navigator.mediaDevices?.getUserMedia) return void setCamError(true);
    let stream: MediaStream | null = null;
    let live = true;
    void navigator.mediaDevices
      .getUserMedia({ video: { ...(choice.videoinput ? { deviceId: { exact: choice.videoinput } } : {}), width: { ideal: 640 }, height: { ideal: 360 } } })
      .then((s) => {
        if (!live) return stop(s);
        stream = s;
        setCamError(false);
        setPreview(s);
        void listDevices().then((list) => live && setDevices(list), () => {});
      })
      .catch(() => {
        if (live) {
          setCamError(true);
          setPreview(null);
        }
      });
    return () => {
      live = false;
      stop(stream);
    };
  }, [value.cam, choice.videoinput]);
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    if (el.srcObject !== preview) el.srcObject = preview;
    if (preview) void el.play().catch(() => {});
  }, [preview]);

  const of = (kind: Device["kind"]) => devices.filter((d) => d.kind === kind);
  const select = (kind: Device["kind"], label: string) => (
    <select className="input min-w-0 max-w-full flex-[1_1_12.5rem]" aria-label={label} value={choice[kind] ?? ""} onChange={(e) => pick(kind, e.target.value)}>
      <option value="">{t("Standard", "Default")}</option>
      {of(kind).map((d) => (
        <option key={d.id} value={d.id}>
          {d.label}
        </option>
      ))}
    </select>
  );
  const lit = litBars(level, BARS);
  const initials = name
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <div className="display-grid min-w-0 gap-4">
      <div className="relative display-grid aspect-video place-items-center overflow-hidden rounded-[0.75rem] bg-dc-stage text-dc-stage-text" data-video={preview ? "true" : "false"}>
        {preview ? (
          <video ref={video} className="dc-video h-full w-full object-cover [transform:scaleX(-1)]" autoPlay playsInline muted aria-label={t("Vorschau deiner Kamera", "Preview of your camera")} />
        ) : (
          <div className="display-grid justify-items-center gap-2 pb-10 text-md opacity-90">
            <span className="display-grid h-16 w-16 place-items-center rounded-[50%] bg-dc-initials text-[1.375rem] font-semibold text-white" aria-hidden>
              {initials || "?"}
            </span>
            <span>{camError && value.cam ? t("Kein Zugriff auf die Kamera", "No access to the camera") : t("Kamera aus", "Camera off")}</span>
          </div>
        )}
        <div className="absolute bottom-3 left-1/2 flex max-w-[calc(100%-1.5rem)] gap-2 [translate:-50%_0]" role="group" aria-label={t("So trittst du bei", "How you join")}>
          <button type="button" className={TOGGLE} aria-pressed={value.mic} data-on={value.mic} onClick={() => update({ ...value, mic: !value.mic })}>
            {value.mic ? <Microphone size={18} aria-hidden /> : <MicrophoneSlash size={18} aria-hidden />}
            <span>{value.mic ? t("Mit Mikrofon", "With microphone") : t("Stumm", "Muted")}</span>
          </button>
          <button type="button" className={TOGGLE} aria-pressed={value.cam} data-on={value.cam} onClick={() => update({ ...value, cam: !value.cam })}>
            {value.cam ? <VideoCamera size={18} aria-hidden /> : <VideoCameraSlash size={18} aria-hidden />}
            <span>{value.cam ? t("Mit Kamera", "With camera") : t("Ohne Kamera", "Without camera")}</span>
          </button>
        </div>
      </div>
      <div className="flex min-w-0 items-center gap-2.5 [&_.button]:flex-none [&>svg]:flex-none [&>svg]:text-muted-foreground">
        <Microphone size={16} aria-hidden />
        <span className="dc-meter inline-flex h-2.5 min-w-0 flex-auto items-center gap-0.75" role="meter" aria-label={t("Pegel des Mikrofons", "Microphone level")} aria-valuemin={0} aria-valuemax={BARS} aria-valuenow={lit} data-active={lit > 0}>
          {Array.from({ length: BARS }, (_, i) => (
            <span key={i} className="h-full flex-1 rounded-[0.125rem] bg-hover transition-dc-bar data-[lit=true]:bg-ok" data-lit={i < lit} />
          ))}
        </span>
        <button
          type="button"
          className="button compact"
          disabled={testing}
          onClick={() => {
            setTesting(true);
            void testSound(choice.audiooutput).finally(() => window.setTimeout(() => setTesting(false), 900));
          }}
        >
          <SpeakerHigh size={14} aria-hidden /> {t("Testton", "Test sound")}
        </button>
      </div>
      {micError && <p className="m-0 rounded-[0.5rem] bg-hover px-3 py-2 text-sm-plus text-secondary-text">{t("Kein Zugriff aufs Mikrofon – erlaube es im Browser.", "No access to the microphone – allow it in the browser.")}</p>}
      <SettingsDisclosure label={t("Kamera, Mikrofon und Lautsprecher wählen", "Choose camera, microphone and speaker")}>
        <SettingsGroup className="dc-devices">
          <SettingsRow label={t("Mikrofon", "Microphone")} className="dc-row" wide>
            {select("audioinput", t("Mikrofon", "Microphone"))}
          </SettingsRow>
          <SettingsRow label={t("Kamera", "Camera")} className="dc-row" wide>
            {select("videoinput", t("Kamera", "Camera"))}
          </SettingsRow>
          {outputSelectable() && of("audiooutput").length > 0 && (
            <SettingsRow label={t("Lautsprecher", "Speaker")} className="dc-row" wide>
              {select("audiooutput", t("Lautsprecher", "Speaker"))}
            </SettingsRow>
          )}
        </SettingsGroup>
      </SettingsDisclosure>
    </div>
  );
}
