"use client";

import { ArrowRightIcon, CheckIcon, RotateCwIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { useSignedInRedirect } from "@/components/auth/use-signed-in-redirect";
import { ZoralogicMark } from "@/components/brand/zoralogic-mark";
import { TagChip } from "@/components/domain/tag-chip";
import { MAIN_CONTENT_ID } from "@/components/shell/app-shell";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

import { RunWalkthrough } from "./run-walkthrough";

/**
 * `/` for signed-out visitors (design spec §12.2): what Zoralogic does, in a few short sections.
 * Signed-in users go straight on to their projects. Approved by Haneef on 20 Dec 2026.
 */
export function Landing() {
  useSignedInRedirect("/projects");
  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-base text-fg">
      <a
        href={`#${MAIN_CONTENT_ID}`}
        className="sr-only z-50 rounded-sm bg-primary px-3 py-1.5 text-label-md text-primary-fg focus:not-sr-only focus:absolute focus:top-1 focus:left-1"
      >
        Skip to main content
      </a>
      <LandingHeader />
      <main id={MAIN_CONTENT_ID} tabIndex={-1} className="flex-1">
        <Hero />
        <Comparison />
        <HowItWorks />
        <WhatYouGet />
        <WorksWith />
        <Faq />
        <ClosingCall />
      </main>
      <LandingFooter />
    </div>
  );
}

const container = "mx-auto w-full max-w-300 px-8";
const sectionHeading =
  "text-[clamp(2.25rem,4.4vw,3.625rem)] leading-[1.02] font-extrabold tracking-[-0.035em]";
const pill =
  "inline-flex h-13 items-center gap-2 rounded-full px-6 text-base font-semibold transition-colors";
const navLink = "text-sm text-fg-muted transition-colors hover:text-primary";

/**
 * Marks what a visitor cannot use yet. Design spec §12.2 lists each label with the phase that
 * removes it.
 */
function ComingSoon({ className }: { className?: string }) {
  return (
    <Badge variant="outline" className={cn("text-fg-muted", className)}>
      Coming soon
    </Badge>
  );
}

function LandingHeader() {
  return (
    <header className="border-b bg-canvas">
      <div className={cn(container, "flex min-h-17 flex-wrap items-center gap-x-8 gap-y-3 py-2")}>
        <Link
          href="/"
          aria-label="Zoralogic home"
          className="flex items-center gap-2.5 rounded-sm text-lg font-bold tracking-[-0.01em] text-fg"
        >
          <ZoralogicMark className="h-5 w-6" />
          Zoralogic
        </Link>
        {/* Phones have no room for these: the page itself, the hero and the footer cover them. */}
        <nav
          aria-label="Main"
          className="order-last hidden w-full gap-x-6 sm:flex lg:order-none lg:w-auto lg:flex-1"
        >
          <a href="#how" className={navLink}>
            How it works
          </a>
          <a href="#what" className={navLink}>
            What you get
          </a>
          <a href="#faq" className={navLink}>
            FAQ
          </a>
          <Link href="/plants" className={navLink}>
            Reference plants
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <Link
            href="/sign-in"
            className="rounded-full px-3.5 py-2 text-sm font-semibold text-fg transition-colors hover:text-primary"
          >
            Sign in
          </Link>
          <Link
            href="/sign-up"
            className="hidden rounded-full bg-primary px-4.5 py-2 text-sm font-bold text-primary-fg transition-colors hover:bg-primary-hover sm:block"
          >
            Create account
          </Link>
        </div>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section className={cn(container, "flex flex-col gap-16 pt-24 pb-30")}>
      <div className="flex flex-col gap-7">
        <p className="font-semibold text-primary">AI PLC programming, verified in simulation</p>
        <h1 className="max-w-262 text-[clamp(3rem,7vw,6rem)] leading-[0.98] font-extrabold tracking-[-0.045em]">
          PLC code, <span className="text-primary">verified before it runs.</span>
        </h1>
        <div className="flex flex-wrap items-end justify-between gap-x-16 gap-y-6">
          <div className="flex max-w-150 flex-col gap-3">
            <p className="text-[1.3125rem] leading-normal text-fg-muted">
              Describe your process. Get Structured Text checked against a simulated plant, faults
              included.
            </p>
            <p className="text-[15px] text-fg-muted">
              <ComingSoon className="mr-1.5 align-[1px]" />
              The agent that writes the code for you. Today you write the Structured Text, and
              Zoralogic checks it.
            </p>
          </div>
          <div className="flex flex-col items-start gap-2.5 xl:items-end">
            <div className="flex flex-wrap gap-2.5">
              <Link
                href="/plants"
                className={cn(
                  pill,
                  "border border-border-strong text-fg hover:border-primary hover:text-primary",
                )}
              >
                Browse the plants
              </Link>
              <Link
                href="/sign-up"
                className={cn(pill, "bg-primary font-bold text-primary-fg hover:bg-primary-hover")}
              >
                Get started
                <ArrowRightIcon aria-hidden="true" className="size-4" />
              </Link>
            </div>
            <p className="text-[13px] text-fg-muted">
              No hardware needed · Reference plants open without an account
            </p>
          </div>
        </div>
      </div>
      <RunWalkthrough />
      <p className="-mt-12 text-[13px] text-fg-muted">
        An illustrated preview of an agent run on the motor start-stop reference plant.
      </p>
    </section>
  );
}

function SectionIntro({ heading, children }: { heading: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end gap-x-16 gap-y-4">
      <h2 className={cn(sectionHeading, "flex-[1_1_520px]")}>{heading}</h2>
      {children ? <p className="flex-[1_1_380px] text-[17px] text-fg-muted">{children}</p> : null}
    </div>
  );
}

function Comparison() {
  return (
    <section className={cn(container, "flex flex-col gap-12 py-30")}>
      <SectionIntro heading="A chat tool can write PLC code. It can’t tell you whether it works.">
        Missing interlocks, stalled sequences and outputs fighting each other usually turn up during
        commissioning, where they are costly or dangerous to fix. Same request, two answers:
      </SectionIntro>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,26rem),1fr))] gap-5">
        <div className="flex flex-col overflow-hidden rounded-[18px] border bg-panel">
          <div className="flex justify-between gap-2 border-b px-4 py-3">
            <span className="text-[15px] font-bold text-fg-muted">From a chat tool</span>
            <span className="font-mono text-code-md text-fg-muted">motor_control.st</span>
          </div>
          <pre className="m-0 flex-1 overflow-x-auto px-4.5 py-4 text-[13px] leading-[1.7] text-fg-muted">
            <b>PROGRAM</b> motor_control{"\n"}
            {"  "}
            <i>(* 6 I/O declared *)</i>
            {"\n"}
            {"  MOTOR := (START_PB "}
            <b>OR</b> MOTOR) <b>AND NOT</b> STOP_PB{"\n"}
            {"           "}
            <b>AND NOT</b> ESTOP;{"\n"}
            {"  FAULT := MOTOR "}
            <b>AND NOT</b> RUN_FB;{"\n"}
            <b>END_PROGRAM</b>
          </pre>
          <div className="flex flex-col gap-1 border-t bg-sunken px-4.5 py-4">
            <p className="text-lg font-bold">Never compiled. Never run.</p>
            <p className="text-sm text-fg-muted">
              Whether it handles a seized motor or an E-stop, you find out on site.
            </p>
          </div>
        </div>
        <div className="flex flex-col overflow-hidden rounded-[18px] border border-border-strong bg-panel">
          <div className="flex justify-between gap-2 border-b px-4 py-3">
            <span className="text-[15px] font-bold">From Zoralogic</span>
            <span className="font-mono text-code-md text-fg-muted">motor_control.st · v2</span>
          </div>
          <pre className="m-0 flex-1 overflow-x-auto px-4.5 py-4 text-[13px] leading-[1.7]">
            <b>PROGRAM</b> motor_control{"\n"}
            {"  "}
            <i className="text-fg-muted">
              (* 6 I/O and fb_timer : <span className="text-syn-type">TON</span> declared *)
            </i>
            {"\n"}
            {"  MOTOR := (START_PB "}
            <b>OR</b> MOTOR) <b>AND NOT</b> STOP_PB{"\n"}
            {"           "}
            <b>AND NOT</b> ESTOP <b>AND NOT</b> FAULT;{"\n"}
            {"  fb_timer(IN := MOTOR "}
            <b>AND NOT</b> RUN_FB, PT := <span className="text-syn-literal">T#2s</span>);{"\n"}
            {"  FAULT := (fb_timer.Q "}
            <b>OR</b> FAULT) <b>AND NOT</b> ESTOP;{"\n"}
            <b>END_PROGRAM</b>
          </pre>
          <div className="flex flex-col gap-2.5 border-t bg-sunken px-4.5 py-4">
            <ul className="flex flex-wrap gap-2 text-[13px] font-semibold">
              <li className="rounded-sm border border-border-strong px-2.5 py-0.5">✓ Compiled</li>
              <li className="rounded-sm border border-border-strong px-2.5 py-0.5">3 scenarios</li>
              <li className="rounded-sm border border-dashed border-warning px-2.5 py-0.5 text-warning-text">
                △ 2 faults injected
              </li>
              <li className="rounded-sm border border-success-border bg-success-surface px-2.5 py-0.5 text-success-text">
                ✓ 6 of 6 checks passed
              </li>
            </ul>
            <p className="text-sm text-fg-muted">
              Round 1 missed the fault lamp when the motor seized, and the trace showed it. Coming
              soon: the agent fixes it before you see the code.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

const STEPS: {
  title: string;
  text: string;
  needsYou?: boolean;
  loop?: boolean;
  soon?: boolean;
}[] = [
  { title: "Describe", text: "Say what the process must do, in plain English.", soon: true },
  {
    title: "Confirm the spec",
    text: "Check the I/O, timers and interlocks it will be held to.",
    needsYou: true,
    soon: true,
  },
  { title: "Generate", text: "A ladder model, compiled into Structured Text.", soon: true },
  { title: "Verify", text: "Run against the plant, faults included.", loop: true },
  {
    title: "Approve and deploy",
    text: "Approve that exact version, then export it or deploy it to OpenPLC.",
    needsYou: true,
    soon: true,
  },
];

function NeedsYou() {
  return (
    <span className="rounded-sm bg-action-surface px-1.5 text-label-sm leading-[18px] text-action-text">
      Needs you
    </span>
  );
}

function HowItWorks() {
  return (
    <section id="how" className="scroll-mt-4 border-t">
      <div className={cn(container, "flex flex-col gap-8 py-30")}>
        <SectionIntro heading="From a sentence to a program you can sign off.">
          Five steps. You make the two decisions; Zoralogic does the rest.
        </SectionIntro>
        <ol className="grid grid-cols-[repeat(auto-fit,minmax(11.875rem,1fr))] gap-3">
          {STEPS.map((step, i) => (
            <li
              key={step.title}
              className={cn(
                "flex flex-col gap-1.5 rounded-[14px] border bg-panel p-4.5",
                step.needsYou && "border-action",
                step.loop && "border-border-strong",
              )}
            >
              <span className="flex items-center justify-between">
                <span className="font-mono text-[13px] text-fg-muted">0{i + 1}</span>
                {step.needsYou ? <NeedsYou /> : null}
              </span>
              <h3 className="text-[17px] font-bold">{step.title}</h3>
              <p className="text-sm text-fg-muted">{step.text}</p>
              {step.loop ? (
                <span className="mt-1 inline-flex items-center gap-1.5 self-start rounded-sm border border-primary px-2 py-0.5 text-xs leading-snug font-semibold text-primary">
                  <RotateCwIcon aria-hidden="true" className="size-3.5 flex-none" />
                  Coming soon: repairs and reruns, up to ~5 rounds
                </span>
              ) : null}
              {step.soon ? (
                <span className="mt-auto pt-2">
                  <ComingSoon />
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

const BENEFITS: { title: string; text: string; soon?: boolean }[] = [
  {
    title: "A spec you confirm",
    text: "Inputs, outputs, timers and interlocks, agreed before any code exists.",
    soon: true,
  },
  {
    title: "Ladder and Structured Text",
    text: "One model behind both: see the power flow of a run, and edit a contact or a preset.",
  },
  {
    title: "Faults tried for you",
    text: "Seized motors, stuck switches and E-stops, with the trace when a check fails.",
  },
  {
    title: "A person approves every deploy",
    text: "Nothing reaches a controller until an engineer signs off on site.",
    soon: true,
  },
];

function Phrase({ n, children }: { n: number; children: ReactNode }) {
  return (
    <span className="border-b-2 border-primary bg-sunken px-0.5 py-px">
      <b className="font-mono text-[11px] text-primary">{n}</b> {children}
    </span>
  );
}

function SpecItem({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[18px_1fr] gap-x-2 gap-y-1.5">
      <b className="font-mono text-code-md leading-5 text-primary">{n}</b>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-bold">{title}</span>
        {children}
      </div>
    </div>
  );
}

function WhatYouGet() {
  return (
    <section id="what" className="scroll-mt-4 border-t bg-panel">
      <div className={cn(container, "flex flex-wrap items-center gap-x-16 gap-y-10 py-30")}>
        <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-6">
          <h2 className={sectionHeading}>
            Your words become a spec. The spec becomes checked code.
          </h2>
          <ul className="flex flex-col gap-4">
            {BENEFITS.map((b) => (
              <li key={b.title} className="grid grid-cols-[22px_1fr] gap-2.5">
                <CheckIcon aria-hidden="true" className="mt-1 size-4.5 text-primary" />
                <div>
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-bold">
                    {b.title}
                    {b.soon ? <ComingSoon /> : null}
                  </p>
                  <p className="text-[15px] text-fg-muted">{b.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <figure
          aria-label="Example: a sentence turned into a spec"
          className="m-0 grid min-w-0 flex-[1_1_540px] grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] rounded-[14px] border border-border-strong bg-canvas"
        >
          <div className="flex flex-col gap-2.5 border-r p-5">
            <span className="text-[13px] font-semibold text-fg-muted">You write</span>
            <p className="text-[17px] leading-[1.9]">
              <Phrase n={1}>Latch the motor on Start, drop it on Stop</Phrase>{" "}
              <Phrase n={3}>or the E-stop</Phrase>, and{" "}
              <Phrase n={2}>
                trip the fault lamp if it doesn’t confirm it’s running within 2 s
              </Phrase>
              .
            </p>
          </div>
          <div className="flex flex-col gap-3.5 p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-fg-muted">The spec it becomes</span>
              <NeedsYou />
            </div>
            <SpecItem n={1} title="Inputs and outputs">
              <span className="flex flex-wrap gap-1">
                {["START_PB", "STOP_PB", "RUN_FB", "MOTOR", "FAULT"].map((tag) => (
                  <TagChip key={tag} tag={tag} />
                ))}
              </span>
            </SpecItem>
            <SpecItem n={2} title="Timer">
              <span className="text-[13px] text-fg-muted">
                <span className="font-mono text-syn-type">TON</span>{" "}
                <span className="font-mono text-syn-literal">T#2s</span>: no run feedback sets{" "}
                <span className="font-mono text-fg">FAULT</span>
              </span>
            </SpecItem>
            <SpecItem n={3} title="Interlock">
              <span className="text-[13px] text-fg-muted">
                <span className="font-mono text-fg">ESTOP</span> switches{" "}
                <span className="font-mono text-fg">MOTOR</span> off, always
              </span>
            </SpecItem>
            <p className="border-t pt-2.5 text-xs text-fg-muted">
              You confirm this before any code is written.
            </p>
          </div>
        </figure>
      </div>
    </section>
  );
}

function WorksWith() {
  return (
    <section aria-label="Works with your tools" className="border-t">
      <div className={cn(container, "flex flex-wrap items-center gap-x-10 gap-y-2.5 py-7")}>
        <span className="text-sm text-fg-muted">Works with your tools</span>
        <ul className="flex flex-wrap gap-x-8 gap-y-2.5 font-mono text-sm font-medium">
          <li>IEC 61131-3 Structured Text</li>
          <li className="flex items-center gap-2">
            PLCopen XML <ComingSoon className="font-sans" />
          </li>
          <li className="flex items-center gap-2">
            CODESYS import <ComingSoon className="font-sans" />
          </li>
          <li>OpenPLC runtime</li>
        </ul>
      </div>
    </section>
  );
}

const QUESTIONS = [
  {
    q: "Does the code go straight onto my PLC?",
    a: "No. Generated logic is a draft until an engineer reviews the evidence and approves that exact version. Deployment needs that approval on site, and every deployment is logged.",
  },
  {
    q: "What does “verified” mean?",
    a: "The program behaved correctly in the scenarios and fault cases you confirmed, against the plant model. It is not proof of correctness in every situation, and it is not certified for safety-critical use.",
  },
  {
    q: "Can the agent change the safety rules?",
    a: "No. The E-stop switches every output off, conflicting outputs are never on together, and outputs start in a safe state. These are fixed checks the agent can’t edit or skip.",
  },
  {
    q: "What if it can’t make the program pass?",
    a: "Coming soon with the agent: it stops after about five repair rounds and tells you exactly which checks still fail, with the trace.",
  },
  {
    q: "Which controllers does it work with?",
    a: "Today, programs run on an OpenPLC runtime in simulation. Coming soon: exporting Structured Text or PLCopen XML for your own tools, and deploying to an OpenPLC controller. Direct download to vendor PLCs comes later.",
  },
  {
    q: "Do I need hardware to try it?",
    a: "No. Programs run against simulated plants, and the reference plants are open without an account.",
  },
];

function Faq() {
  return (
    <section id="faq" className="scroll-mt-4 border-t">
      <div className={cn(container, "flex flex-wrap gap-x-16 gap-y-8 py-30")}>
        <h2 className={cn(sectionHeading, "flex-[1_1_300px]")}>Before you start.</h2>
        <div className="min-w-0 flex-[2_1_560px] border-t">
          {QUESTIONS.map(({ q, a }) => (
            <details key={q} className="group border-b py-4.5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[17px] font-bold [&::-webkit-details-marker]:hidden">
                {q}
                <span
                  aria-hidden="true"
                  className="flex-none text-2xl leading-none font-normal text-primary"
                >
                  <span className="group-open:hidden">+</span>
                  <span className="hidden group-open:inline">−</span>
                </span>
              </summary>
              <p className="mt-2.5 max-w-160 text-[15px] text-fg-muted">{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function ClosingCall() {
  return (
    <section>
      <div className={cn(container, "pt-10 pb-30")}>
        <div className="flex flex-wrap items-center justify-between gap-x-12 gap-y-8 rounded-[28px] bg-primary p-[clamp(1.75rem,5vw,3.5rem)] text-primary-fg">
          <div className="flex flex-[1_1_460px] flex-col gap-3.5">
            <h2 className={sectionHeading}>Write your first program.</h2>
            <p className="text-lg opacity-85">
              Try the Structured Text playground with the real compiler. No hardware needed.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/sign-up"
              className={cn(pill, "bg-primary-fg font-bold text-primary hover:opacity-90")}
            >
              Get started
            </Link>
            <Link
              href="/plants"
              className={cn(pill, "border border-primary-fg text-primary-fg hover:opacity-90")}
            >
              Browse the plants
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

function LandingFooter() {
  return (
    <footer className="border-t bg-sunken">
      <div
        className={cn(
          container,
          "flex flex-wrap items-start justify-between gap-x-12 gap-y-6 pt-10 pb-6",
        )}
      >
        <div className="flex max-w-115 flex-col gap-2">
          <span className="inline-flex items-center gap-2.5 font-bold">
            <ZoralogicMark />
            Zoralogic
          </span>
          <p className="text-[13px] text-fg-muted">
            Generated logic is a draft until an engineer approves it. Zoralogic is not certified for
            safety-critical use.
          </p>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-7 gap-y-2">
          <Link href="/plants" className={navLink}>
            Reference plants
          </Link>
          <Link href="/playground" className={navLink}>
            Playground
          </Link>
          <Link href="/sign-in" className={navLink}>
            Sign in
          </Link>
          <Link href="/sign-up" className={navLink}>
            Create account
          </Link>
        </nav>
      </div>
      <div className={cn(container, "pb-8 text-xs text-fg-muted")}>© 2026 Zoralogic</div>
    </footer>
  );
}
