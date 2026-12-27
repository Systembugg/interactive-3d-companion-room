import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Bell, Cam, Move, Wand } from "./icons";
import { Stage, type ActivityId, type Mode, type Mood } from "./scene/stage";
import { cn } from "./utils/cn";

const LOG: { id: ActivityId; time: string; label: string }[] = [
  { id: "flowers", time: "11:00", label: "Admiring the flowers" },
  { id: "read", time: "11:30", label: "Reading a book" },
  { id: "music", time: "12:00", label: "Listening to music" },
  { id: "sofa", time: "12:30", label: "Relaxing on the sofa" },
  { id: "nap", time: "13:00", label: "Taking a nap" },
  { id: "sun", time: "13:30", label: "Basking in the sun" },
  { id: "work", time: "14:00", label: "Working" },
];

/** Words another app may send to drive the companion. */
const STATUS: Record<string, ActivityId> = {
  working: "work", busy: "work", running: "work", reading: "read", researching: "read", listening: "music",
  waiting: "sofa", relaxing: "sofa", idle: "sun", sleeping: "nap", offline: "nap", done: "flowers",
};

function Entry({ time, label, active }: { time: string; label: string; active?: boolean }) {
  return (
    <span className={cn("inline-flex h-7 items-center gap-2.5 rounded-lg px-3 transition-colors duration-200", active && "bg-black text-white")}>
      <span className="wide text-[10.5px] font-semibold tabular-nums">{time}</span>
      <span className="text-[12.5px] font-medium">{label}</span>
    </span>
  );
}

function Tool({ label, on, onClick, children }: { label: string; on?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      title={label}
      onClick={onClick}
      className={cn(
        "grid size-10 place-items-center rounded-full transition duration-200 hover:bg-neutral-100 active:scale-90 focus-visible:outline-2 focus-visible:outline-black",
        on && "bg-black text-white hover:bg-black"
      )}
    >
      {children}
    </button>
  );
}

export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const [face, setFace] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("overview");
  const [mood, setMood] = useState<Mood>("day");
  const [now, setNow] = useState<ActivityId>("work");
  const [open, setOpen] = useState(false);
  const [lit, setLit] = useState<ActivityId | null>(null);
  const [moving, setMoving] = useState(false);
  const [menu, setMenu] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!host.current) return;
    let s: Stage;
    try {
      s = new Stage(host.current, {
        onReady: setFace,
        onMode: setMode,
        onActivity: setNow,
        onMood: setMood,
        onMoveMode: setMoving,
        onLog: (o, h) => {
          setOpen(o);
          setLit(h);
        },
      });
    } catch {
      setFailed(true);
      return;
    }
    stage.current = s;
    if (import.meta.env.VITE_DEBUG) (window as unknown as { __stage: Stage }).__stage = s;

    // let a host page or another script report what it is really doing
    const setStatus = (word: string) => {
      const id = STATUS[word.toLowerCase()];
      if (id) s.play(id);
      return Boolean(id);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.data && e.data.type === "companion:status" && typeof e.data.status === "string") setStatus(e.data.status);
    };
    window.addEventListener("message", onMessage);
    (window as unknown as { companion: object }).companion = { setStatus, call: () => s.callOver() };
    return () => {
      window.removeEventListener("message", onMessage);
      s.dispose();
      stage.current = null;
    };
  }, []);

  // the log opens at the latest entries, then glides to the top like in the video
  useEffect(() => {
    const el = list.current;
    if (!open || !el) return;
    el.scrollTop = el.scrollHeight;
    const t = window.setTimeout(() => el.scrollTo({ top: 0, behavior: "smooth" }), 420);
    return () => window.clearTimeout(t);
  }, [open]);

  const pick = useCallback((id: ActivityId) => {
    setLit(id);
    stage.current?.play(id);
    // play() ends the opening sequence, which closes the log; keep it up for a beat
    setOpen(true);
    setLit(id);
    window.setTimeout(() => {
      setOpen(false);
      setLit(null);
    }, 1200);
  }, []);

  const toggleLog = () => {
    stage.current?.stopFilm();
    setLit(null);
    setOpen((o) => !o);
  };

  const current = LOG.find((l) => l.id === now) ?? LOG[6];
  const past = LOG.filter((l) => l.id !== "work");
  const round = "grid size-[41px] place-items-center rounded-full bg-[#b4b4b4] text-white shadow-[0_2px_8px_rgba(0,0,0,.08),inset_0_0_0_.5px_rgba(0,0,0,.25)] transition active:scale-95 hover:bg-[#a6a6a6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black";

  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-white">
      <header className="relative z-20 flex h-16 shrink-0 items-center justify-between px-3.5">
        <button type="button" aria-label="Activity log" aria-expanded={open} onClick={toggleLog} className={round}>
          <svg width="20" height="12" viewBox="0 0 20 12" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
            <path d="M1 2.2h18M1 9.8h18" />
          </svg>
        </button>
        <button type="button" aria-label="Go to the companion" onClick={() => mode === "overview" && stage.current?.toggleCamera()} className="size-10 overflow-hidden rounded-full bg-black transition active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-black">
          {face && <img src={face} alt="" className="size-full" draggable={false} />}
        </button>
        <button type="button" aria-label="More" aria-expanded={menu} onClick={() => setMenu((m) => !m)} className={round}>
          <svg width="18" height="4" viewBox="0 0 18 4" fill="currentColor" aria-hidden="true">
            <circle cx="2.4" cy="2" r="1.6" />
            <circle cx="9" cy="2" r="1.6" />
            <circle cx="15.6" cy="2" r="1.6" />
          </svg>
        </button>
        {menu && (
          <>
            <button type="button" aria-label="Close menu" className="fixed inset-0 cursor-default" onClick={() => setMenu(false)} />
            <div className="absolute top-[60px] right-3.5 w-48 overflow-hidden rounded-xl bg-white py-1 text-[13px] font-medium shadow-[0_8px_30px_rgba(0,0,0,.16)]">
              {[
                ["Replay the sequence", () => stage.current?.replay()],
                [mode === "overview" ? "Follow the companion" : "Show the whole room", () => stage.current?.toggleCamera()],
                [mood === "day" ? "Evening light" : "Daylight", () => stage.current?.setMood(mood === "day" ? "evening" : "day")],
              ].map(([t, f]) => (
                <button
                  key={t as string}
                  type="button"
                  onClick={() => {
                    (f as () => void)();
                    setMenu(false);
                  }}
                  className="block w-full px-4 py-2.5 text-left hover:bg-neutral-100 focus-visible:bg-neutral-100 focus-visible:outline-none"
                >
                  {t as string}
                </button>
              ))}
            </div>
          </>
        )}
      </header>

      <div ref={host} className={cn("relative min-h-0 flex-1 bg-[#fcf9f4]", moving ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing")}>
        <div className={cn("pointer-events-none absolute inset-0 z-10 bg-[#fcf9f4] transition-opacity duration-700", face && "opacity-0")} />
        {failed && <p className="absolute inset-0 z-10 grid place-items-center px-8 text-center text-sm">This room needs WebGL. Turn on hardware acceleration in your browser settings, then reload.</p>}
      </div>

      <footer className="relative z-10 h-[92px] shrink-0 bg-white">
        <div className={cn("absolute inset-x-0 bottom-full overflow-hidden bg-white transition-[height] duration-500 ease-[cubic-bezier(.3,.9,.3,1)]", open ? "h-[102px]" : "h-0")}>
          <div ref={list} className="log h-[102px] snap-y overflow-y-auto pt-1">
            {past.map((l) => (
              <button key={l.id} type="button" tabIndex={open ? 0 : -1} onClick={() => pick(l.id)} className="flex h-[33px] w-full snap-start items-center justify-center focus-visible:outline-none focus-visible:[&>span]:bg-neutral-200">
                <Entry {...l} active={lit === l.id} />
              </button>
            ))}
          </div>
        </div>
        <button type="button" onClick={() => (open ? pick("work") : toggleLog())} className="flex h-[42px] w-full items-end justify-center focus-visible:outline-none focus-visible:[&>span]:bg-neutral-200">
          <Entry {...(open ? LOG[6] : current)} active={lit === "work"} />
        </button>
        <nav className="flex justify-center" aria-label="Companion controls">
          <Tool label="Call the companion over" onClick={() => stage.current?.callOver()}>
            <Bell />
          </Tool>
          <Tool label={mode === "overview" ? "Follow the companion" : "Show the whole room"} onClick={() => stage.current?.toggleCamera()}>
            <Cam following={mode === "follow"} />
          </Tool>
          <Tool label="Tap the floor to walk there" on={moving} onClick={() => stage.current?.setMoveMode(!moving)}>
            <Move />
          </Tool>
          <Tool label={mood === "day" ? "Evening light" : "Daylight"} onClick={() => stage.current?.setMood(mood === "day" ? "evening" : "day")}>
            <Wand />
          </Tool>
        </nav>
      </footer>
    </main>
  );
}
