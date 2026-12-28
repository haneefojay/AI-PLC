"use client";

import { PauseIcon, PlayIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { TagChip } from "@/components/domain/tag-chip";
import { ZoralogicMark } from "@/components/brand/zoralogic-mark";
import { usePrefersReducedMotion } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

/**
 * The landing hero's "see it in action" walkthrough: an illustrated run of the workspace
 * (docs/design/spec.md §3) on the motor start-stop reference plant, in six steps that loop.
 * It is a drawing, not a recording: replace it with a screen recording once the run workspace
 * (F4–F5) ships. With reduced motion it starts paused on the last step.
 */

const SCENES = [
  {
    title: "Describe the process",
    text: "You explain the motor control in plain English, as you would to a colleague.",
  },
  {
    title: "Confirm the spec",
    text: "The agent proposes the I/O, the timer and six checks. Nothing is generated until you confirm.",
  },
  {
    title: "Generate and compile",
    text: "Structured Text is generated and compiled with a real compiler, then run against the plant.",
  },
  {
    title: "A fault fails a check",
    text: "With the motor seized, the fault lamp never comes on. Assertion A5 fails, and the trace shows where.",
  },
  {
    title: "The agent repairs it",
    text: "It reads the trace, adds a 2 s timer and runs every scenario again.",
  },
  {
    title: "All checks pass",
    text: "Six of six assertions pass in every scenario. An engineer can now request deployment.",
  },
] as const;

const SCENE_MS = 4500;
const TICK_MS = 250;
const LAST = SCENES.length - 1;

type StageState = "done" | "current" | "needs" | "locked";

const STAGE_LABELS = ["Describe", "Spec", "Generate & verify", "Review & approve", "Deploy"];
const STAGE_STATES: StageState[][] = [
  ["current", "locked", "locked", "locked", "locked"],
  ["done", "needs", "locked", "locked", "locked"],
  ["done", "done", "current", "locked", "locked"],
  ["done", "done", "current", "locked", "locked"],
  ["done", "done", "current", "locked", "locked"],
  ["done", "done", "done", "needs", "locked"],
];
const STAGE_NOTES = [
  ["", "", "", "", ""],
  ["", "needs you", "", "", ""],
  ["", "v1 confirmed", "round 1 running", "", ""],
  ["", "v1 confirmed", "round 1 failed", "", ""],
  ["", "v1 confirmed", "round 2 running", "", ""],
  ["", "v1 confirmed", "passed, round 2", "needs you", ""],
];
const STAGE_ACTIONS = [
  "Send",
  "Confirm spec v1",
  "Stop run",
  "Stop run",
  "Stop run",
  "Request deployment",
];
const RUN_STATES = [
  "Idle",
  "Waiting for you",
  "Round 1 running",
  "Round 1 failed",
  "Round 2 running",
  "Run finished",
];

export function RunWalkthrough() {
  const reducedMotion = usePrefersReducedMotion();
  const [touched, setTouched] = useState(false);
  const [scene, setScene] = useState(0);
  const [progress, setProgress] = useState(0);
  const [userPlaying, setUserPlaying] = useState(true);

  // With reduced motion, nothing moves until the visitor presses play or picks a step.
  const playing = userPlaying && (!reducedMotion || touched);
  const shown = reducedMotion && !touched ? LAST : scene;

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setProgress((p) => {
        const next = p + TICK_MS / SCENE_MS;
        if (next < 1) return next;
        setScene((s) => (s + 1) % SCENES.length);
        return 0;
      });
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [playing]);

  const pick = (index: number) => {
    setTouched(true);
    setScene(index);
    setProgress(0);
  };
  const togglePlay = () => {
    if (!touched) {
      setTouched(true);
      setScene(shown);
      setUserPlaying(!playing);
      return;
    }
    setUserPlaying(!playing);
  };

  const current = SCENES[shown];

  return (
    <figure className="m-0 rounded-3xl border border-border bg-panel p-3">
      <div
        tabIndex={0}
        role="region"
        aria-label="Run workspace example"
        className="overflow-x-auto rounded-2xl border border-border-strong bg-canvas"
      >
        <div
          role="img"
          aria-label={`Zoralogic run workspace, step ${shown + 1} of ${SCENES.length}: ${current.title}. ${current.text}`}
          className="grid min-w-[66rem] grid-rows-[40px_44px_470px_24px] text-body-sm"
        >
          <WorkspaceHeader />
          <StageBar scene={shown} />
          <div className="grid min-h-0 grid-cols-[210px_minmax(0,1fr)_290px] overflow-hidden">
            <SpecPane scene={shown} />
            <ProgramPane scene={shown} />
            <AgentPane scene={shown} />
          </div>
          <div className="flex items-center overflow-hidden border-t bg-panel font-mono text-code-sm whitespace-nowrap text-fg-muted">
            {[
              "● Connected",
              RUN_STATES[shown],
              "strucpp 1.0.0",
              "OpenPLC",
              "Motor start-stop · level 3",
            ].map((item) => (
              <span key={item} className="border-r px-2.5 last:border-r-0">
                {item}
              </span>
            ))}
          </div>
        </div>
      </div>
      <figcaption className="flex flex-wrap items-center gap-x-5 gap-y-3 px-2 pt-4 pb-1">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={playing ? "Pause the walkthrough" : "Play the walkthrough"}
          className="inline-flex size-10 flex-none cursor-pointer items-center justify-center rounded-full border border-border-strong bg-canvas text-fg transition-colors hover:border-primary hover:text-primary"
        >
          {playing ? (
            <PauseIcon aria-hidden="true" className="size-4" />
          ) : (
            <PlayIcon aria-hidden="true" className="size-4" />
          )}
        </button>
        <div className="min-w-0 flex-[1_1_320px]" aria-live="polite">
          <p className="text-[15px] font-bold">
            {shown + 1} of {SCENES.length} · {current.title}
          </p>
          <p className="text-sm text-fg-muted">{current.text}</p>
        </div>
        <div className="grid flex-[1_1_360px] grid-cols-6 gap-1.5">
          {SCENES.map((s, i) => (
            <button
              key={s.title}
              type="button"
              onClick={() => pick(i)}
              aria-label={`Step ${i + 1}: ${s.title}`}
              aria-current={i === shown ? "step" : undefined}
              className="flex h-6 cursor-pointer items-center"
            >
              <span className="block h-1 w-full overflow-hidden rounded-full bg-border">
                <span
                  className="block h-full bg-primary"
                  style={{
                    width: `${i < shown ? 100 : i === shown ? Math.round((touched || !reducedMotion ? progress : 1) * 100) : 0}%`,
                  }}
                />
              </span>
            </button>
          ))}
        </div>
      </figcaption>
    </figure>
  );
}

function WorkspaceHeader() {
  return (
    <div className="flex items-center gap-4 border-b bg-panel px-3">
      <span className="inline-flex items-center gap-2 text-title-sm">
        <ZoralogicMark />
        Zoralogic
      </span>
      <span className="text-fg-muted">
        Projects / Conveyor line / <span className="font-mono text-fg">motor_control</span>
      </span>
      <span className="ml-auto text-fg-muted">● Connected</span>
    </div>
  );
}

function StageBar({ scene }: { scene: number }) {
  const states = STAGE_STATES[scene];
  const filled = scene === 1 || scene === LAST;
  return (
    <div className="flex items-center gap-1.5 border-b bg-panel px-3 whitespace-nowrap">
      {STAGE_LABELS.map((label, i) => {
        const state = states[i];
        const note = STAGE_NOTES[scene][i];
        return (
          <span
            key={label}
            className={cn(
              "inline-flex items-center gap-1.5 border-b-2 border-transparent py-0.5",
              state === "current" && "border-primary",
              state === "needs" && "border-action",
              state === "locked" && "text-fg-muted",
            )}
          >
            <span
              className={cn(
                "inline-flex size-[18px] items-center justify-center rounded-full border border-transparent text-label-sm",
                state === "done" && "bg-fg text-canvas",
                state === "current" && "border-2 border-primary",
                state === "needs" && "bg-action-surface text-action-text",
                state === "locked" && "border-dashed border-border-strong",
              )}
            >
              {state === "done" ? "✓" : i + 1}
            </span>
            {label}
            {note ? (
              <span
                className={cn(
                  "font-semibold text-fg-muted",
                  note === "needs you" && "text-action-text",
                  note === "round 1 failed" && "text-danger-text",
                )}
              >
                {note}
              </span>
            ) : null}
            {i < STAGE_LABELS.length - 1 ? <span className="pl-1 text-fg-muted">›</span> : null}
          </span>
        );
      })}
      <span
        className={cn(
          "ml-auto inline-flex h-7 items-center rounded-sm border px-3 font-bold",
          filled ? "border-action bg-action text-action-fg" : "border-border-strong",
        )}
      >
        {STAGE_ACTIONS[scene]}
      </span>
    </div>
  );
}

function PaneTitle({ children }: { children: ReactNode }) {
  return <span className="font-semibold">{children}</span>;
}

function SpecPane({ scene }: { scene: number }) {
  const ok = { icon: "✓", tone: "text-success-text" };
  const wait = { icon: "○", tone: "text-fg-muted" };
  const bad = { icon: "✕", tone: "text-danger-text" };
  const early = scene < 3 || scene === 4;
  const asserts = [
    { id: "A1", text: "starts within 0.5 s", ...(early ? wait : ok) },
    { id: "A3", text: "Stop within 0.3 s", ...(early ? wait : ok) },
    { id: "A5", text: "trips the fault lamp", ...(scene === 3 ? bad : scene === LAST ? ok : wait) },
  ];
  return (
    <div className="flex flex-col gap-3 overflow-hidden border-r bg-panel p-2.5">
      <div className="flex items-center justify-between">
        <PaneTitle>Spec</PaneTitle>
        {scene > 0 ? (
          <span
            className={cn(
              "rounded-sm px-1.5 text-label-sm",
              scene === 1 ? "bg-action-surface text-action-text" : "bg-sunken text-fg-muted",
            )}
          >
            {scene === 1 ? "Unconfirmed" : "v1 confirmed"}
          </span>
        ) : null}
      </div>
      {scene === 0 ? (
        <p className="text-fg-muted">No spec yet: describe your process to the agent.</p>
      ) : (
        <div className="flex animate-fade-in flex-col gap-3">
          <div className="flex flex-col items-start gap-1">
            <span className="font-semibold text-fg-muted">Inputs 4</span>
            <TagChip tag="START_PB" address="%IX0.0" />
            <TagChip tag="STOP_PB" address="%IX0.1" />
            <TagChip tag="ESTOP" address="%IX0.2" />
            <span className="flex items-center gap-1.5">
              <TagChip tag="RUN_FB" address="%IX0.3" />
              {scene >= 3 ? <span className="font-semibold text-warning-text">△ fault</span> : null}
            </span>
          </div>
          <div className="flex flex-col items-start gap-1">
            <span className="font-semibold text-fg-muted">Outputs 2</span>
            <TagChip tag="MOTOR" address="%QX0.0" />
            <TagChip tag="FAULT" address="%QX0.1" energised={scene === LAST} />
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="font-semibold text-fg-muted">Assertions 6</span>
            {asserts.map((a) => (
              <span key={a.id}>
                <span className={cn("font-bold", a.tone)}>{a.icon}</span> {a.id} {a.text}
              </span>
            ))}
            <span className="text-fg-muted">
              {scene === 3 || scene === LAST ? "+ 3 more passed" : "+ 3 more"}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

const Kw = ({ children }: { children: ReactNode }) => <b className="font-bold">{children}</b>;
const Ty = ({ children }: { children: ReactNode }) => (
  <span className="text-syn-type">{children}</span>
);
const Lit = ({ children }: { children: ReactNode }) => (
  <span className="text-syn-literal">{children}</span>
);

const DECLS: ReactNode[] = [
  <>
    {"    "}
    <Kw>VAR</Kw>
  </>,
  <>
    {"      START_PB "}
    <Kw>AT</Kw> %IX0.0 : <Ty>BOOL</Ty>; STOP_PB <Kw>AT</Kw> %IX0.1 : <Ty>BOOL</Ty>;
  </>,
  <>
    {"      ESTOP "}
    <Kw>AT</Kw> %IX0.2 : <Ty>BOOL</Ty>; RUN_FB <Kw>AT</Kw> %IX0.3 : <Ty>BOOL</Ty>;
  </>,
  <>
    {"      MOTOR "}
    <Kw>AT</Kw> %QX0.0 : <Ty>BOOL</Ty>; FAULT <Kw>AT</Kw> %QX0.1 : <Ty>BOOL</Ty>;
  </>,
];
const MOTOR_LINES: ReactNode[] = [
  <>
    {"    MOTOR := (START_PB "}
    <Kw>OR</Kw> MOTOR) <Kw>AND NOT</Kw> STOP_PB
  </>,
  <>
    {"             "}
    <Kw>AND NOT</Kw> ESTOP <Kw>AND NOT</Kw> FAULT;
  </>,
];
const TIMER_DECL = (
  <>
    {"      fb_timer : "}
    <Ty>TON</Ty>;
  </>
);
const TIMER_CALL = (
  <>
    {"    fb_timer(IN := MOTOR "}
    <Kw>AND NOT</Kw> RUN_FB, PT := <Lit>T#2s</Lit>);
  </>
);
const FAULT_LATCH = (
  <>
    {"    FAULT := (fb_timer.Q "}
    <Kw>OR</Kw> FAULT) <Kw>AND NOT</Kw> ESTOP;
  </>
);
const FAULT_V1 = (
  <>
    {"    FAULT := "}
    <Lit>FALSE</Lit>;
  </>
);
const HEAD = (
  <>
    {"  "}
    <Kw>PROGRAM</Kw> motor_control
  </>
);
const END_VAR = (
  <>
    {"    "}
    <Kw>END_VAR</Kw>
  </>
);
const TAIL = (
  <>
    {"  "}
    <Kw>END_PROGRAM</Kw>
  </>
);

const V1 = [HEAD, ...DECLS, END_VAR, ...MOTOR_LINES, FAULT_V1, TAIL];
const V2 = [HEAD, ...DECLS, TIMER_DECL, END_VAR, ...MOTOR_LINES, TIMER_CALL, FAULT_LATCH, TAIL];

function Code({ lines }: { lines: ReactNode[] }) {
  return (
    <pre className="m-0 animate-fade-in py-2 text-code-md leading-[18px]">
      {lines.map((line, i) => (
        <div key={i}>
          <span className="inline-block w-7 pr-2 text-right text-fg-muted">{i + 1}</span>
          {line}
        </div>
      ))}
    </pre>
  );
}

function Diff() {
  const rows: { mark: " " | "+" | "−"; line: ReactNode }[] = [
    { mark: " ", line: DECLS[3] },
    { mark: "+", line: TIMER_DECL },
    { mark: " ", line: END_VAR },
    { mark: " ", line: MOTOR_LINES[0] },
    { mark: " ", line: MOTOR_LINES[1] },
    { mark: "−", line: FAULT_V1 },
    { mark: "+", line: TIMER_CALL },
    { mark: "+", line: FAULT_LATCH },
    { mark: " ", line: TAIL },
  ];
  return (
    <pre className="m-0 animate-fade-in py-2 text-code-md leading-[18px]">
      {rows.map((row, i) => (
        <div
          key={i}
          className={cn(row.mark === "+" && "bg-diff-add", row.mark === "−" && "bg-diff-del")}
        >
          <span className="inline-block w-7 pr-2 text-right text-fg-muted">{row.mark}</span>
          {row.line}
        </div>
      ))}
      <div className="pl-7 text-fg-muted">+3 −1 lines</div>
    </pre>
  );
}

function ProgramPane({ scene }: { scene: number }) {
  const changes = scene === 4;
  const compile =
    scene < 2 ? "" : scene === 2 ? "Compiling…" : scene === 4 ? "Compiled" : "✓ 0 problems";
  return (
    <div className="grid min-h-0 min-w-0 grid-rows-[36px_1fr_200px]">
      <div className="flex items-center gap-3 border-b px-3 whitespace-nowrap">
        <span className="font-mono">motor_control.st</span>
        <span className="inline-flex rounded-sm border">
          <span className={cn("px-2 font-semibold", !changes && "bg-sunken")}>ST</span>
          <span className={cn("px-2 font-semibold", changes && "bg-sunken")}>Changes</span>
        </span>
        <span className="text-fg-muted">{scene < 2 ? "" : scene < 4 ? "v1" : "v2"}</span>
        {scene >= 2 ? (
          <span className="font-semibold text-warning-text">
            △ Draft — requires engineer review
          </span>
        ) : null}
        <span
          className={cn(
            "ml-auto font-semibold",
            scene === 2 ? "text-fg-muted" : "text-success-text",
          )}
        >
          {compile}
        </span>
      </div>
      <div className="min-h-0 overflow-hidden">
        {scene < 2 ? (
          <div className="flex h-full items-center justify-center text-fg-muted">
            The program opens once you confirm the spec.
          </div>
        ) : scene === 4 ? (
          <Diff />
        ) : (
          <Code key={scene < 4 ? "v1" : "v2"} lines={scene < 4 ? V1 : V2} />
        )}
      </div>
      <EvidenceDock scene={scene} />
    </div>
  );
}

function EvidenceDock({ scene }: { scene: number }) {
  const note =
    scene === 3
      ? "Round 1 · feedback-lost · A5 failed"
      : scene === LAST
        ? "Round 2 · feedback-lost · passed"
        : "";
  const idle =
    scene < 2
      ? "Evidence appears here when a run starts."
      : scene === 2
        ? "Running scenario normal, then 2 fault scenarios…"
        : "Running all 3 scenarios again…";
  return (
    <div className="grid min-h-0 grid-rows-[32px_1fr] border-t bg-panel">
      <div className="flex items-center gap-3.5 border-b px-3 whitespace-nowrap">
        <span className="text-fg-muted">Assertions 6</span>
        <span className="border-b-2 border-primary py-1.5 font-semibold">Trace &amp; plant</span>
        <span className="text-fg-muted">Problems 0</span>
        <span className="text-fg-muted">Run log</span>
        <span
          className={cn(
            "ml-auto font-semibold",
            scene === 3 && "text-danger-text",
            scene === LAST && "text-success-text",
          )}
        >
          {note}
        </span>
      </div>
      {scene === 3 || scene === LAST ? (
        <TraceAndPlant failed={scene === 3} />
      ) : (
        <div className="flex items-center justify-center text-fg-muted">{idle}</div>
      )}
    </div>
  );
}

function Signal({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 300 24"
      preserveAspectRatio="none"
      className="h-[22px] w-full"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const line = {
  fill: "none",
  vectorEffect: "non-scaling-stroke" as const,
};

function TraceAndPlant({ failed }: { failed: boolean }) {
  // The motor seizes (fault motor-seized), so RUN_FB never arrives. Round 1 leaves MOTOR on and
  // FAULT off (A5 fails 3 s after start); round 2 trips FAULT and drops MOTOR after 2 s.
  const motorOff = failed ? 225 : 100;
  return (
    <div className="grid animate-fade-in grid-cols-[minmax(0,1fr)_190px]">
      <div className="grid grid-cols-[138px_minmax(0,1fr)] items-center gap-x-2.5 gap-y-1.5 border-r px-3 py-2.5">
        <TagChip tag="START_PB" address="%IX0.0" />
        <Signal>
          <polyline
            points="0,20 50,20 50,4 58,4 58,20 225,20 225,4 231,4 231,20 300,20"
            {...line}
            strokeWidth={1.5}
            className="stroke-fg-muted"
          />
        </Signal>
        <TagChip tag="△ RUN_FB" address="%IX0.3" />
        <Signal>
          <polyline
            points={failed ? "75,20 75,4 225,4 225,20" : "75,20 75,4 100,4 100,20"}
            {...line}
            strokeWidth={1.5}
            strokeDasharray="4 3"
            className="stroke-warning"
          />
          <polyline points="0,20 300,20" {...line} strokeWidth={1.5} className="stroke-fg-muted" />
        </Signal>
        <TagChip tag="MOTOR" address="%QX0.0" />
        <Signal>
          <rect x="50" y="4" width={motorOff - 50} height="16" className="fill-energised-surface" />
          <polyline
            points={`0,20 50,20 50,4 ${motorOff},4 ${motorOff},20 300,20`}
            {...line}
            strokeWidth={2}
            className="stroke-energised"
          />
        </Signal>
        <TagChip tag="FAULT" address="%QX0.1" />
        <Signal>
          {failed ? (
            <>
              <rect x="125" y="0" width="175" height="24" className="fill-danger-surface" />
              <line
                x1="125"
                y1="0"
                x2="125"
                y2="24"
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
                className="stroke-danger-text"
              />
              <polyline
                points="0,20 300,20"
                {...line}
                strokeWidth={1.5}
                className="stroke-fg-muted"
              />
            </>
          ) : (
            <>
              <rect x="100" y="4" width="200" height="16" className="fill-energised-surface" />
              <polyline
                points="0,20 100,20 100,4 300,4"
                {...line}
                strokeWidth={2}
                className="stroke-energised"
              />
            </>
          )}
        </Signal>
        <span />
        <div className="flex justify-between text-[10px] text-fg-muted">
          <span className="font-mono">0 s</span>
          <span className={cn("font-semibold", failed ? "text-danger-text" : "text-success-text")}>
            {failed ? "A5: no fault lamp 3 s after start" : "A5 passed: fault lamp on at 4 s"}
          </span>
          <span className="font-mono">12 s</span>
        </div>
      </div>
      <div className="flex flex-col items-center justify-center gap-1.5 p-2.5">
        <div className="flex flex-col items-center gap-1 rounded-sm border border-dashed border-warning px-2 py-1.5">
          <span className="text-[10px] font-bold text-warning-text">FAULT INJECTED · seized</span>
          <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
            <circle
              cx="28"
              cy="28"
              r="24"
              strokeWidth="2"
              className={
                failed ? "fill-energised-surface stroke-energised" : "fill-none stroke-fg-muted"
              }
            />
            <text
              x="28"
              y="33"
              textAnchor="middle"
              fontSize="15"
              fontWeight="700"
              className="fill-fg"
            >
              M1
            </text>
          </svg>
          <span className="text-fg-muted">
            {failed ? "Commanded on, not turning" : "Motor stopped"}
          </span>
        </div>
        <span className="text-fg-muted">
          Fault lamp{" "}
          <span className={cn("font-semibold", !failed && "text-energised")}>
            {failed ? "off" : "on"}
          </span>
        </span>
      </div>
    </div>
  );
}

function LogBlock({
  tone,
  title,
  children,
}: {
  tone: "neutral" | "action" | "danger" | "success";
  title: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "animate-fade-in rounded-sm border p-2",
        tone === "action" && "border-action",
        tone === "danger" && "border-danger-text",
        tone === "success" && "border-success-text",
      )}
    >
      <span
        className={cn(
          "font-semibold",
          tone === "danger" && "text-danger-text",
          tone === "success" && "text-success-text",
        )}
      >
        {title}
      </span>
      <p className="text-fg-muted">{children}</p>
    </div>
  );
}

function AgentPane({ scene }: { scene: number }) {
  const r1Failed = scene >= 3;
  const r2Passed = scene === LAST;
  return (
    <div className="flex flex-col gap-2 overflow-hidden border-l bg-panel p-2.5">
      <div className="flex justify-between">
        <PaneTitle>Agent</PaneTitle>
        <span className="text-fg-muted">Run log</span>
      </div>
      <div className="border-l-2 border-border-strong pl-2">
        <span className="text-fg-muted">You · 09:08</span>
        <p>
          Latch the conveyor motor on Start, drop it on Stop or the E-stop. Trip the fault lamp if
          it doesn’t confirm it runs within 2 s.
        </p>
      </div>
      {scene >= 1 ? (
        <LogBlock
          tone={scene === 1 ? "action" : "neutral"}
          title={
            <>
              Spec proposed{" "}
              <span className={scene === 1 ? "text-action-text" : "font-normal text-fg-muted"}>
                {scene === 1 ? "needs you" : "confirmed 09:12"}
              </span>
            </>
          }
        >
          6 I/O · 1 timer · 6 checks · motor start-stop plant
        </LogBlock>
      ) : null}
      {scene >= 2 ? (
        <LogBlock
          tone={r1Failed ? "danger" : "neutral"}
          title={r1Failed ? "✕ Round 1" : "Round 1 · running"}
        >
          {r1Failed
            ? "5 of 6 assertions. A5 failed in feedback-lost: no fault lamp."
            : "Compiling with strucpp 1.0.0…"}
        </LogBlock>
      ) : null}
      {scene >= 4 ? (
        <div className="animate-fade-in">
          <span className="font-semibold">Explanation</span>
          <p className="text-fg-muted">
            Added a 2 s TON on MOTOR AND NOT RUN_FB, so FAULT latches and drops MOTOR.
          </p>
        </div>
      ) : null}
      {scene >= 4 ? (
        <LogBlock
          tone={r2Passed ? "success" : "neutral"}
          title={r2Passed ? "✓ Round 2" : "Round 2 · running"}
        >
          {r2Passed
            ? "Compiled · 6 of 6 assertions · 3 scenarios · +3 −1 lines"
            : "Compiled · running 3 scenarios…"}
        </LogBlock>
      ) : null}
      <div className="mt-auto rounded-sm border border-border-strong p-2 text-fg-muted">
        {scene === 0 ? "Latch the conveyor motor on Start…" : "Ask the agent…"}
      </div>
    </div>
  );
}
