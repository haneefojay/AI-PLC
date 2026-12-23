import type { BenchmarkSummaryDetail, ProgramExports } from "@aiplc/ts-contracts";
import { expect, type Page, type Route, type WebSocketRoute } from "@playwright/test";

import clean from "./compile/clean.json";
import motorLadder from "./ladder/motor-start-stop.json";
import wastewaterLadder from "./ladder/wastewater-sbr.json";
import motorDetail from "./plants/motor-start-stop.json";
import motorNormal from "./plants/motor-start-stop.normal.trace.json";
import plants from "./plants/plants.json";
import exportFiles from "./runs/exports.json";
import failedReport from "./runs/failed-report.json";
import failedRun from "./runs/failed-run.json";
import programs from "./runs/programs.json";
import { apiError, mockSignedIn, ORG_ID, USAGE, USER_ID } from "./session";
import toolchainInfo from "./toolchain-info.json";

// A mocked API for the workspace that keeps state; reports, runs and versions are recorded from
// the real API.

export const PROJECT = failedRun.project_id;
export const LIVE_RUN = "01a29a00-0000-7000-8000-000000000001";
export const SOURCE = programs[1].source; // v2, the known-bad program: the latest version here
export const TS = "2026-12-21T10:00:00Z";

/** The motor's ladder program, as the version the run on screen verified. */
export const LADDER_SOURCE = motorLadder.source;

/** What the server does with a ladder, as far as these tests change one: its presets. */
function compiled(ladder: typeof motorLadder.ladder) {
  const block = ladder.rungs.map((rung) => rung.block).find((b) => b);
  return motorLadder.source.replace("T#2000ms", `T#${block?.preset_ms}ms`);
}

/** What the PLC held inside during the recorded trace, with the timer running from `since`. */
function internalValues(since: number) {
  const t_ms = motorNormal.t_ms.map((t) => t + 6);
  const { io, variables } = motorLadder.ladder;
  const plain = [...io.map((p) => ({ ...p, name: p.tag })), ...variables].map(({ name, type }) => ({
    name,
    type,
    values:
      motorNormal.signals.find((s) => s.name === name)?.values ??
      t_ms.map(() => (type === "BOOL" ? false : 0)),
  }));
  const elapsed = t_ms.map((t) => Math.min(2000, Math.max(0, t - since)));
  return {
    version: 1,
    scenario: "normal",
    t_ms,
    values: [
      ...plain,
      { name: "FEEDBACK_TMR.Q", type: "BOOL", values: elapsed.map((ms) => ms === 2000) },
      { name: "FEEDBACK_TMR.ET", type: "TIME", values: elapsed },
    ],
  };
}

export interface MockOptions {
  /** The latest version is a ladder program: the motor's, or the long one of the wastewater plant. */
  ladder?: boolean | "wastewater";
  /** `GET …/exports` answers with this over what was recorded for the failed program. */
  exports?: Partial<ProgramExports>;
  /** The run recorded the PLC's internal values; the timer has run since `at_ms`. */
  timerSince?: number;
  /** `POST /v1/ladder/compile` answers this in place of a compilation. */
  refuseLadder?: ReturnType<typeof apiError>;
  archived?: boolean;
  bench?: boolean;
  exhausted?: boolean;
  /** No version and no run yet. */
  empty?: boolean;
  usage?: Record<string, unknown>;
  /** Answer to `POST /v1/runs` in place of a new run. */
  refuseRun?: ReturnType<typeof apiError>;
  /** `GET …/spec`; nothing described when left out. */
  spec?: Record<string, unknown>;
  /** Answers to `POST …/spec/messages`, in order: the events of the stream, or a refusal. */
  replies?: {
    events?: string;
    refuse?: ReturnType<typeof apiError>;
    then?: Record<string, unknown>;
  }[];
  /** `PATCH …/spec` conflicts once: the state another tab left. */
  specConflict?: Record<string, unknown>;
  /** The latest run is this agent run, with its report and rounds. */
  agentRun?: {
    run: Record<string, unknown>;
    report?: Record<string, unknown>;
    rounds: Record<string, unknown>[];
    explanation?: string;
  };
  /** `GET …/versions/{id}/bench`, the level 1 plant of a confirmed version. */
  specBench?: Record<string, unknown>;
  ai?: { used_usd: number; limit_usd: number; remaining_usd: number };
  /** `scripted` of the latest version, as stored with it. */
  scriptedProgram?: boolean | null;
  /** The plant's description has another version than the one the run used. */
  plantVersion?: string;
  /** The published benchmark results; none when left out. */
  benchmark?: BenchmarkSummaryDetail[];
  /** Another tab saved a draft: the first PUT conflicts with this text. */
  conflictWith?: string;
}

export async function mockWorkspace(page: Page, options: MockOptions = {}) {
  await mockSignedIn(page);
  const calls = {
    saves: 0,
    /** The kind of each saved program. */
    kinds: [] as string[],
    /** The program of each run asked for. */
    ran: [] as unknown[],
    runs: [] as (string | undefined)[],
    puts: [] as string[],
    cancels: 0,
    messages: [] as Record<string, unknown>[],
    exports: [] as string[],
    patches: [] as Record<string, unknown>[],
  };
  let spec: Record<string, unknown> = options.spec ?? {
    revision: 0,
    draft: null,
    plant_id: null,
    messages: [],
    versions: [],
  };
  const replies = [...(options.replies ?? [])];
  let specConflict = options.specConflict;
  const exhausted = { status: "error", failure_category: "budget_exhausted" };
  const run = options.agentRun
    ? { ...failedRun, mode: "agent", ...options.agentRun.run }
    : options.exhausted
      ? {
          ...failedRun,
          ...exhausted,
          mode: "agent",
          program_id: null,
          program_sha256: null,
          scenarios_done: 0,
        }
      : options.bench
        ? {
            ...failedRun,
            mode: "agent",
            plant_id: "spec-bench",
            verification_level: "specification",
          }
        : failedRun;
  const report = options.agentRun
    ? { ...failedReport, ...options.agentRun.report }
    : options.exhausted
      ? {
          ...failedReport,
          ...exhausted,
          program: null,
          error: { message: "The run reached its budget." },
          compile: { ok: false, diagnostics: [] },
          summary: {
            scenarios_total: 3,
            scenarios_passed: 0,
            scenarios_not_run: 3,
            assertions_checked: 0,
            assertions_failed: 0,
          },
          scenarios: failedReport.scenarios.map((scenario) => ({
            ...scenario,
            outcome: "not_run",
            assertions: [],
            trace_sha256: null,
          })),
        }
      : options.bench
        ? {
            ...failedReport,
            verification_level: "specification",
            plant: { ...failedReport.plant, id: "spec-bench", name: "Specification bench" },
          }
        : failedReport;
  const ladderFile = (
    options.ladder === "wastewater" ? wastewaterLadder : motorLadder
  ) as typeof motorLadder;
  const versions = options.empty
    ? []
    : options.ladder
      ? [
          { ...programs[1], source_kind: "ladder", label: null, source: ladderFile.source },
          programs[2],
        ]
      : [programs[1], programs[2]];
  const ladders = new Map([[programs[1].id, ladderFile.ladder]]);
  if (options.scriptedProgram !== undefined && versions[0])
    versions[0] = { ...versions[0], scripted: options.scriptedProgram as boolean };
  let draft: Record<string, unknown> | null = null;
  let revision = 0;
  let live: Record<string, unknown> | null = null;
  let socket: WebSocketRoute | null = null;
  let seq = 0;
  let liveRounds: Record<string, unknown>[] = [];

  const makeDraft = (source: string, base: unknown) => {
    revision += 1;
    return {
      project_id: PROJECT,
      source,
      sha256: "0".repeat(64),
      size_bytes: source.length,
      base_program_id: base,
      revision,
      updated_at: TS,
    };
  };
  if (options.conflictWith !== undefined) revision = 4;

  await page.routeWebSocket(/\/api\/v1\/runs\/.*\/events/, (ws) => {
    socket = ws;
  });
  await page.route(
    (url) => url.pathname.startsWith("/api/v1/") && url.pathname !== "/api/v1/me",
    async (route: Route) => {
      const request = route.request();
      const method = request.method();
      const parts = new URL(request.url()).pathname.split("/").slice(3);
      const at = (...want: string[]) =>
        parts.length === want.length && want.every((w, i) => w === "*" || w === parts[i]);
      const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });

      if (at("me", "usage"))
        return json({
          runs: { ...USAGE.runs, active: live && !live.finished_at ? 1 : 0, ...options.usage },
          ai: options.ai ?? USAGE.ai,
        });
      if (at("projects", PROJECT, "spec")) {
        if (method === "GET") return json(spec);
        const body = request.postDataJSON() as Record<string, unknown>;
        calls.patches.push(body);
        if (specConflict) {
          spec = specConflict;
          specConflict = undefined;
          return route.fulfill(apiError(409, "conflict", "The draft changed."));
        }
        spec = {
          ...spec,
          draft: body.draft,
          ...("plant_id" in body ? { plant_id: body.plant_id } : {}),
          revision: Number(spec.revision) + 1,
        };
        return json(spec);
      }
      if (at("projects", PROJECT, "spec", "messages")) {
        calls.messages.push(request.postDataJSON() as Record<string, unknown>);
        const reply = replies.shift();
        if (reply?.then) spec = reply.then;
        if (!reply || reply.refuse)
          return route.fulfill(reply?.refuse ?? apiError(500, "internal", "No reply is set."));
        return route.fulfill({ contentType: "text/event-stream", body: reply.events ?? "" });
      }
      if (at("projects", PROJECT, "spec", "confirm")) {
        const versions = spec.versions as Record<string, unknown>[];
        const version = {
          id: `01a29a00-0000-7000-8000-0000000001${String(versions.length + 1).padStart(2, "0")}`,
          spec: spec.draft,
          plant_id: spec.plant_id,
          created_at: TS,
        };
        spec = { ...spec, versions: [...versions, version], revision: Number(spec.revision) + 1 };
        return json(version, 201);
      }
      if (parts.at(-1) === "bench")
        return options.specBench
          ? json(options.specBench)
          : route.fulfill(apiError(404, "not_found", "Not found."));
      if (at("runs", "*", "rounds"))
        return json(parts[1] === LIVE_RUN ? liveRounds : (options.agentRun?.rounds ?? []));
      if (at("runs", "*", "explanation"))
        return json({ explanation: options.agentRun?.explanation ?? null });
      if (at("plants")) return json(plants);
      if (at("plants", "motor-start-stop"))
        return json({ ...motorDetail, version: options.plantVersion ?? motorDetail.version });
      if (at("benchmark", "summaries"))
        return json({
          items: (options.benchmark ?? []).map(({ id, published_at, summary }) => ({
            id,
            published_at,
            task_set: summary.task_set,
            provider: summary.model.provider,
            model: summary.model.model,
            repeats: summary.repeats,
            scored: summary.scored,
            planned: summary.planned,
            descriptive_only: summary.descriptive_only,
            stages: summary.stages,
          })),
        });
      if (at("benchmark", "summaries", "*")) {
        const found = options.benchmark?.find((b) => b.id === parts[2]);
        return found ? json(found) : route.fulfill(apiError(404, "not_found", "Not found."));
      }
      if (at("toolchain", "info")) return json(toolchainInfo);
      if (at("toolchain", "compile")) return json(clean.response);
      if (at("projects", PROJECT))
        return json({
          id: PROJECT,
          organization_id: ORG_ID,
          name: "Motor start/stop",
          description: "",
          created_by_user_id: USER_ID,
          created_at: "2026-12-10T09:00:00Z",
          updated_at: "2026-12-17T15:30:00Z",
          archived_at: options.archived ? TS : null,
        });
      if (at("projects", PROJECT, "programs")) {
        if (method === "POST") {
          calls.saves += 1;
          const body = request.postDataJSON() as {
            source_kind: string;
            source?: string;
            ladder?: typeof motorLadder.ladder;
          };
          calls.kinds.push(body.source_kind);
          const source = body.ladder ? compiled(body.ladder) : String(body.source);
          if (versions[0]?.source === source) return json(versions[0]);
          const saved = {
            ...programs[0],
            source,
            source_kind: body.source_kind,
            version: (versions[0]?.version ?? 0) + 1,
          };
          if (body.ladder) ladders.set(saved.id, body.ladder);
          versions.unshift(saved);
          return json(saved, 201);
        }
        return json({ items: versions, next_cursor: null });
      }
      if (at("ladder", "compile")) {
        if (options.refuseLadder) return route.fulfill(options.refuseLadder);
        const { ladder } = request.postDataJSON() as { ladder: typeof motorLadder.ladder };
        return json({ source: compiled(ladder), source_map: motorLadder.source_map });
      }
      if (at("programs", "*", "exports"))
        return json({
          ...exportFiles.described,
          program_id: parts[1],
          written_as: options.ladder ? "ladder" : "st",
          version: versions.find((p) => p.id === parts[1])?.version ?? 1,
          ...options.exports,
        });
      if (at("programs", "*", "export")) {
        const format = new URL(request.url()).searchParams.get("format") as "st" | "plcopen-xml";
        calls.exports.push(format);
        const { headers, body } = exportFiles.files[format];
        return route.fulfill({ headers, body });
      }
      if (at("programs", "*", "ladder")) {
        const found = versions.find((p) => p.id === parts[1]);
        if (!found) return route.fulfill(apiError(404, "not_found", "Not found."));
        const isLadder = found.source_kind === "ladder";
        return json({
          program_id: found.id,
          source_kind: found.source_kind,
          source: found.source,
          ladder: isLadder ? ladders.get(found.id) : null,
          source_map: isLadder ? ladderFile.source_map : null,
        });
      }
      if (at("programs", "*")) {
        const found = [...versions, ...programs].find((p) => p.id === parts[1]);
        return found ? json(found) : route.fulfill(apiError(404, "not_found", "Not found."));
      }
      if (at("projects", PROJECT, "program-draft")) {
        if (method === "GET") return json({ draft });
        if (method === "DELETE") {
          draft = null;
          return route.fulfill({ status: 204 });
        }
        const body = request.postDataJSON() as Record<string, unknown>;
        calls.puts.push(String(body.source));
        if (options.conflictWith !== undefined && body.revision !== revision) {
          return route.fulfill(
            apiError(409, "conflict", "The draft changed elsewhere.", [
              {
                current: {
                  ...makeDraft(options.conflictWith, versions[0]?.id ?? null),
                  revision: (revision = 5),
                },
              },
            ]),
          );
        }
        draft = makeDraft(String(body.source), body.base_program_id);
        return json(draft);
      }
      if (at("projects", PROJECT, "runs"))
        return json({
          items: [...(live ? [live] : []), ...(options.empty ? [] : [run])].filter((r) =>
            [null, r.program_id].includes(new URL(request.url()).searchParams.get("program_id")),
          ),
          next_cursor: null,
        });
      if (at("runs") && method === "POST") {
        calls.runs.push(request.headers()["idempotency-key"]);
        if (options.refuseRun) return route.fulfill(options.refuseRun);
        const asked = request.postDataJSON() as Record<string, unknown>;
        calls.ran.push(asked.program_id);
        live = {
          ...failedRun,
          ...(asked.program_id ? { program_id: asked.program_id } : {}),
          ...(asked.spec_version_id
            ? { mode: "agent", program_id: null, spec_version_id: asked.spec_version_id }
            : {}),
          id: LIVE_RUN,
          status: "queued",
          failure_category: null,
          queue_position: 1,
          scenarios_done: 0,
          last_event_seq: 0,
          created_at: new Date().toISOString(),
          started_at: null,
          finished_at: null,
        };
        return json(live, 201);
      }
      if (at("runs", LIVE_RUN) && live) return json(live);
      if (at("runs", LIVE_RUN, "cancel")) {
        calls.cancels += 1;
        live = { ...live, cancel_requested_at: TS };
        return json(live);
      }
      if (at("runs", LIVE_RUN, "report"))
        return live?.finished_at
          ? json({ ...failedReport, run_id: LIVE_RUN })
          : route.fulfill(apiError(409, "conflict", "The run has not finished."));
      if (at("runs", failedRun.id)) return json(run);
      if (at("runs", failedRun.id, "report")) return json(report);
      if (at("runs", "*", "trace")) return json(motorNormal);
      if (at("runs", "*", "internal-values") && options.timerSince !== undefined)
        return json(internalValues(options.timerSince));
      return route.fulfill(apiError(404, "not_found", "Not found."));
    },
  );

  return {
    calls,
    /** Sends run events on the open socket, numbered in order. */
    async emit(...events: Record<string, unknown>[]) {
      await expect.poll(() => socket !== null).toBe(true);
      for (const event of events) socket!.send(JSON.stringify({ ...event, seq: ++seq, ts: TS }));
    },
    setRounds(rounds: Record<string, unknown>[]) {
      liveRounds = rounds;
    },
    finish() {
      live = {
        ...live,
        status: "failed",
        failure_category: "assertions_failed",
        scenarios_done: 3,
        started_at: TS,
        finished_at: TS,
      };
    },
  };
}

export const editor = (page: Page) => page.locator(".monaco-editor").first();
export const runButton = (page: Page) => page.getByRole("button", { name: "Run", exact: true });

export async function open(page: Page, path = "") {
  await page.goto(`/projects/${PROJECT}${path}`);
}

export async function typeAtStart(page: Page, text: string) {
  await editor(page).locator(".view-lines").click();
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.type(text);
}

/** The Agent pane is first; the run history is one press away (design spec §14.2). */
export async function openHistory(page: Page) {
  await page.getByRole("button", { name: "Run history" }).click();
}

/** Nothing is cut off sideways: not the page, the run bar, the editor toolbar or a pane's bar. */
export async function expectNoSidewaysOverflow(page: Page) {
  const over = await page.evaluate(() =>
    [
      document.documentElement,
      ...document.querySelectorAll('[role="toolbar"], [data-workspace-pane-header]'),
    ]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.getAttribute("aria-label") ?? el.tagName),
  );
  expect(over).toEqual([]);
}
