/**
 * Generated from schemas/run-event.schema.json by `pnpm --filter @aiplc/ts-contracts generate`.
 * Do not edit by hand: change the schema (docs/specs/run-events.md), then regenerate.
 */

/**
 * One event of a run's live stream. Meaning: docs/specs/run-events.md.
 */
export type RunEventRunEventsV1 =
  | {
      type: "stage_changed";
      seq: Seq;
      ts: Ts;
      status:
        | "queued"
        | "compiling"
        | "simulating"
        | "evaluating"
        | "passed"
        | "failed"
        | "cancelled"
        | "timed_out"
        | "error";
    }
  | {
      type: "log";
      seq: Seq;
      ts: Ts;
      level: "info" | "warning" | "error";
      message: string;
    }
  | {
      type: "scenario_started";
      seq: Seq;
      ts: Ts;
      scenario: ScenarioId;
      index: number;
      total: number;
      faults: string[];
      duration_ms: number;
      step_ms: number;
      signals: {
        name: string;
        kind: "input" | "output" | "state";
        type: "BOOL" | "INT" | "REAL";
        /**
         * As in trace.v1 (added in F4; optional).
         */
        source?: "operator" | "plant" | "plc";
        /**
         * As in trace.v1 (added in F4; optional).
         */
        iec_location?: string | null;
        /**
         * As in trace.v1 (added in F4; optional).
         */
        unit?: string | null;
        /**
         * As in trace.v1 (added in F4; optional).
         */
        faulted?: boolean;
        /**
         * As in trace.v1 section 7 (added in F4; optional).
         */
        actual_signal?: string | null;
      }[];
    }
  | {
      type: "io_sample";
      seq: Seq;
      ts: Ts;
      scenario: ScenarioId;
      /**
       * @minItems 1
       */
      t_ms: [number, ...number[]];
      values: {
        [k: string]: (boolean | number)[];
      };
    }
  | {
      type: "internal_sample";
      seq: Seq;
      ts: Ts;
      scenario: ScenarioId;
      /**
       * @minItems 1
       */
      t_ms: [number, ...number[]];
      values: {
        [k: string]: (boolean | number)[];
      };
    }
  | {
      type: "assertion_result";
      seq: Seq;
      ts: Ts;
      scenario: ScenarioId;
      id: string;
      fixed: boolean;
      status: "passed" | "failed";
      checks: number;
      failures: {
        start_ms: number;
        end_ms: number;
        message: string;
      }[];
    }
  | {
      type: "scenario_finished";
      seq: Seq;
      ts: Ts;
      scenario: ScenarioId;
      outcome: "passed" | "failed";
    }
  | {
      type: "completed";
      seq: Seq;
      ts: Ts;
      status: "passed" | "failed" | "cancelled" | "timed_out" | "error";
      failure_category:
        | null
        | (
            | "compile_error"
            | "assertions_failed"
            | "cancelled"
            | "time_limit"
            | "sandbox_error"
            | "runtime_error"
            | "plant_not_polled"
            | "trace_invalid"
            | "worker_lost"
            | "worker_shutdown"
            | "internal"
            | "provider_error"
            | "budget_exhausted"
            | "ai_paused"
          );
    }
  | {
      type: "round_started";
      seq: Seq;
      ts: Ts;
      round: number;
    }
  | {
      type: "program_updated";
      seq: Seq;
      ts: Ts;
      round: number;
      program_id: string;
    }
  | {
      type: "tool_call";
      seq: Seq;
      ts: Ts;
      round: number;
      tool: string;
    }
  | {
      type: "tool_result";
      seq: Seq;
      ts: Ts;
      round: number;
      tool: string;
    };
export type Seq = number;
export type Ts = string;
export type ScenarioId = string;
