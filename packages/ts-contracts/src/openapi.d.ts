/**
 * Generated from apps/api/openapi.json by `pnpm --filter @aiplc/ts-contracts generate`.
 * Do not edit by hand: change the API, run `make openapi`, then regenerate.
 */

export interface paths {
    "/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Health
         * @description Report that the process is up. Dependency checks belong in a readiness probe.
         */
        get: operations["health_health_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/toolchain/compile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Compile Source
         * @description Compile one Structured Text source and return its diagnostics.
         *
         *     Returns 200 whether or not the program compiled: compile errors are the result.
         */
        post: operations["compile_source_v1_toolchain_compile_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/toolchain/info": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Toolchain Info
         * @description The pinned compiler and runtime. Read from configuration; needs no running service.
         */
        get: operations["toolchain_info_v1_toolchain_info_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/plants": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Plants
         * @description The reference plant catalogue.
         */
        get: operations["list_plants_v1_plants_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/plants/{plant_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Plant
         * @description The full definition with the fixed safety rules applied to it.
         *
         *     The ETag is the version hash: a client holding that version gets 304.
         */
        get: operations["get_plant_v1_plants__plant_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/v1/plants/{plant_id}/reference-trace": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get Reference Trace
         * @description The golden program's committed trace for one scenario (`trace.v1`).
         */
        get: operations["get_reference_trace_v1_plants__plant_id__reference_trace_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /** ActionEvent */
        ActionEvent: {
            /** T Ms */
            t_ms: number;
            /**
             * Type
             * @constant
             */
            type: "action";
            /** Signal */
            signal: string;
            /** Value */
            value: boolean | number;
        };
        /** AppliedSafetyRule */
        AppliedSafetyRule: {
            /**
             * Id
             * @example SR-ESTOP
             */
            id: string;
            /** Text */
            text: string;
            /**
             * Fixed
             * @description Applied in code to every run; no API can remove or edit it.
             * @default true
             * @constant
             */
            fixed: true;
            /** Expressions */
            expressions: components["schemas"]["SafetyRuleExpression"][];
        };
        /** AssertionResult */
        AssertionResult: {
            /** Id */
            id: string;
            /**
             * Fixed
             * @description True for the fixed safety rules (`SR-…`).
             */
            fixed: boolean;
            /** Text */
            text: string;
            /** Expression */
            expression: string;
            /**
             * Status
             * @enum {string}
             */
            status: "passed" | "failed";
            /** Checks */
            checks: number;
            /** Failures */
            failures: components["schemas"]["TraceFailure"][];
        };
        /** AssertionSpec */
        AssertionSpec: {
            /** Id */
            id: string;
            /** Text */
            text: string;
            /** Expression */
            expression: string;
            /** Scenarios */
            scenarios?: string[] | null;
        };
        /** CommandBind */
        CommandBind: {
            /** Command */
            command: string;
        };
        /** CompileRequest */
        CompileRequest: {
            /**
             * Source
             * @description The whole Structured Text program as one file, at most 64 KiB in UTF-8.
             * @example PROGRAM main
             *       VAR a : INT; END_VAR
             *       a := a + 1;
             *     END_PROGRAM
             */
            source: string;
        };
        /** CompileResult */
        CompileResult: {
            /**
             * Ok
             * @description True when the program compiled; it may still carry warnings.
             */
            ok: boolean;
            /**
             * Diagnostics
             * @description Errors and warnings in the compiler's order, messages unchanged.
             */
            diagnostics: components["schemas"]["Diagnostic"][];
            compiler: components["schemas"]["CompilerName"];
            /**
             * Duration Ms
             * @description Wall-clock time, sandbox start included.
             */
            duration_ms: number;
        };
        /** CompilerName */
        CompilerName: {
            /**
             * Name
             * @example strucpp
             */
            name: string;
            /**
             * Version
             * @example 1.0.0
             */
            version: string;
        };
        /**
         * Diagnostic
         * @description One compiler message, located in the submitted source when the compiler says where.
         */
        Diagnostic: {
            /**
             * Line
             * @description 1-based line, null if unlocated
             */
            line?: number | null;
            /**
             * Column
             * @description 1-based column
             */
            column?: number | null;
            /**
             * End Line
             * @description End line of the span
             */
            end_line?: number | null;
            /**
             * End Column
             * @description End column (exclusive)
             */
            end_column?: number | null;
            /**
             * Severity
             * @enum {string}
             */
            severity: "error" | "warning" | "info";
            /**
             * Code
             * @description The compiler's diagnostic code
             */
            code?: string | null;
            /**
             * Message
             * @description The compiler's own message, unchanged
             */
            message: string;
        };
        /** Diagram */
        Diagram: {
            /** Width */
            width: number;
            /** Height */
            height: number;
            /** Items */
            items: components["schemas"]["DiagramItem"][];
            /**
             * Links
             * @default []
             */
            links: components["schemas"]["DiagramLink"][];
        };
        /** DiagramItem */
        DiagramItem: {
            /** Ref */
            ref: string;
            /**
             * Symbol
             * @enum {string}
             */
            symbol: "tank" | "pump" | "valve" | "motor" | "level_switch" | "level_sensor" | "pushbutton" | "selector" | "estop" | "lamp";
            /** X */
            x: number;
            /** Y */
            y: number;
            /** Label */
            label?: string | null;
        };
        /** DiagramLink */
        DiagramLink: {
            /** From */
            from: string;
            /** To */
            to: string;
            /**
             * Kind
             * @enum {string}
             */
            kind: "pipe" | "signal";
        };
        /** DriveBind */
        DriveBind: {
            /** Command */
            command: string;
            /** Feedback */
            feedback?: string | null;
        };
        /** ErrorBody */
        ErrorBody: {
            code: components["schemas"]["ErrorCode"];
            /** Message */
            message: string;
            /** Retryable */
            retryable: boolean;
            /** Request Id */
            request_id: string;
            /** Details */
            details?: {
                [key: string]: unknown;
            }[] | null;
        };
        /**
         * ErrorCode
         * @enum {string}
         */
        ErrorCode: "bad_request" | "unauthorized" | "forbidden" | "not_found" | "method_not_allowed" | "conflict" | "payload_too_large" | "validation_error" | "rate_limited" | "internal_error" | "service_unavailable" | "timeout";
        /**
         * ErrorResponse
         * @description The body of every error response.
         */
        ErrorResponse: {
            error: components["schemas"]["ErrorBody"];
        };
        /** EstopFault */
        EstopFault: {
            /** Id */
            id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "estop";
            /** Description */
            description: string;
            /** At S */
            at_s: number;
            /** Duration S */
            duration_s: number;
        };
        /** FaultEvent */
        FaultEvent: {
            /** T Ms */
            t_ms: number;
            /**
             * Type
             * @enum {string}
             */
            type: "fault_on" | "fault_off";
            /** Fault */
            fault: string;
        };
        /** HealthResponse */
        HealthResponse: {
            /**
             * Status
             * @constant
             */
            status: "ok";
            /** Version */
            version: string;
        };
        /** Interlock */
        Interlock: {
            /** Outputs */
            outputs: [
                string,
                string
            ];
            /** Reason */
            reason: string;
        };
        /** IoPoint */
        IoPoint: {
            /** Tag */
            tag: string;
            /**
             * Type
             * @enum {string}
             */
            type: "BOOL" | "INT";
            /**
             * Direction
             * @enum {string}
             */
            direction: "input" | "output";
            /** Address */
            address: number;
            /** Description */
            description: string;
            /** Role */
            role?: "estop" | null;
            /** Active */
            active?: ("high" | "low") | null;
            /** Class */
            class?: ("actuator" | "indicator") | null;
            /** Unit */
            unit?: string | null;
            scale?: components["schemas"]["Scale"] | null;
            /** @description The Modbus table, derived from type and direction (output only). */
            readonly table: components["schemas"]["Table"];
            /**
             * Iec Location
             * @description The derived IEC located-variable address (output only).
             */
            readonly iec_location: string;
        };
        /** JammedActuatorFault */
        JammedActuatorFault: {
            /** Id */
            id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "jammed_actuator";
            /** Description */
            description: string;
            /**
             * At S
             * @default 0
             */
            at_s: number;
            /** Target */
            target: string;
        };
        /** KnownBad */
        KnownBad: {
            /** File */
            file: string;
            /** Description */
            description: string;
            /** Scenario */
            scenario: string;
            /** Fails */
            fails: string;
        };
        /** LevelSensorParams */
        LevelSensorParams: {
            /** Tank */
            tank: string;
            /**
             * Noise Pct
             * @default 0
             */
            noise_pct: number;
        };
        /** LevelSensorSpec */
        LevelSensorSpec: {
            /** Id */
            id: string;
            /** Name */
            name?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "level_sensor";
            params: components["schemas"]["LevelSensorParams"];
            bind: components["schemas"]["OutputBind"];
        };
        /** LevelSwitchParams */
        LevelSwitchParams: {
            /** Tank */
            tank: string;
            /** At Pct */
            at_pct: number;
            /**
             * True When
             * @enum {string}
             */
            true_when: "above" | "below";
        };
        /** LevelSwitchSpec */
        LevelSwitchSpec: {
            /** Id */
            id: string;
            /** Name */
            name?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "level_switch";
            params: components["schemas"]["LevelSwitchParams"];
            bind: components["schemas"]["OutputBind"];
        };
        /** MotorParams */
        MotorParams: {
            /**
             * Feedback Delay S
             * @default 0.2
             */
            feedback_delay_s: number;
        };
        /** MotorSpec */
        MotorSpec: {
            /** Id */
            id: string;
            /** Name */
            name?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "motor";
            /**
             * @default {
             *       "feedback_delay_s": 0.2
             *     }
             */
            params: components["schemas"]["MotorParams"];
            bind: components["schemas"]["DriveBind"];
        };
        /** OutputBind */
        OutputBind: {
            /** Output */
            output: string;
        };
        /** PlantDetail */
        PlantDetail: {
            /**
             * Version
             * @description The definition's content hash; also sent as the ETag.
             */
            version: string;
            /** @description The `plants.v1` definition, as validated. */
            definition: components["schemas"]["PlantSpec"];
            /** Safety Rules */
            safety_rules: components["schemas"]["AppliedSafetyRule"][];
        };
        /** PlantList */
        PlantList: {
            /** Items */
            items: components["schemas"]["PlantSummary"][];
            /**
             * Next Cursor
             * @description Always null: the catalogue fits in one page.
             */
            next_cursor?: string | null;
        };
        /**
         * PlantSpec
         * @description A plant definition as written (after schema validation).
         */
        PlantSpec: {
            /**
             * Version
             * @constant
             */
            version: 1;
            /** Id */
            id: string;
            /** Name */
            name: string;
            /** Description */
            description: string;
            /**
             * @default {
             *       "step_ms": 50,
             *       "scan_ms": 20,
             *       "poll_ms": 20,
             *       "startup_s": 2
             *     }
             */
            timing: components["schemas"]["Timing"];
            /** Io */
            io: components["schemas"]["IoPoint"][];
            /** Components */
            components: (components["schemas"]["MotorSpec"] | components["schemas"]["PumpSpec"] | components["schemas"]["ValveSpec"] | components["schemas"]["TankSpec"] | components["schemas"]["LevelSwitchSpec"] | components["schemas"]["LevelSensorSpec"])[];
            /**
             * Interlocks
             * @default []
             */
            interlocks: components["schemas"]["Interlock"][];
            /**
             * Faults
             * @default []
             */
            faults: (components["schemas"]["StuckSensorFault"] | components["schemas"]["SensorFailureFault"] | components["schemas"]["JammedActuatorFault"] | components["schemas"]["EstopFault"])[];
            /** Scenarios */
            scenarios: components["schemas"]["Scenario"][];
            /** Assertions */
            assertions: components["schemas"]["AssertionSpec"][];
            diagram?: components["schemas"]["Diagram"] | null;
            reference?: components["schemas"]["Reference"] | null;
        };
        /** PlantSummary */
        PlantSummary: {
            /**
             * Id
             * @example tank-fill-drain
             */
            id: string;
            /** Name */
            name: string;
            /** Description */
            description: string;
            /**
             * Version
             * @description The definition's content hash, `sha256:` + 64 hex digits.
             */
            version: string;
            /**
             * Io Count
             * @description Entries in the I/O map.
             */
            io_count: number;
            /** Scenarios */
            scenarios: components["schemas"]["ScenarioSummary"][];
        };
        /** PressAction */
        PressAction: {
            /** At S */
            at_s: number;
            /** Press */
            press: string;
            /**
             * Hold S
             * @default 0.5
             */
            hold_s: number;
        };
        /** Provenance */
        Provenance: {
            /** Plant Version */
            plant_version: string;
            /** Program Sha256 */
            program_sha256: string;
            compiler: components["schemas"]["ToolIdentity"];
            runtime: components["schemas"]["RuntimeIdentity"];
            /** Simulator Version */
            simulator_version: string;
            /** Seed */
            seed: number;
            timing: components["schemas"]["TraceTiming"];
        };
        /** PumpParams */
        PumpParams: {
            /** Flow Lps */
            flow_lps: number;
            /** Tank */
            tank: string;
            /**
             * Feedback Delay S
             * @default 0.2
             */
            feedback_delay_s: number;
        };
        /** PumpSpec */
        PumpSpec: {
            /** Id */
            id: string;
            /** Name */
            name?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "pump";
            params: components["schemas"]["PumpParams"];
            bind: components["schemas"]["DriveBind"];
        };
        /** Reference */
        Reference: {
            /** Golden */
            golden: string;
            /**
             * Known Bad
             * @default []
             */
            known_bad: components["schemas"]["KnownBad"][];
        };
        /** RuntimeIdentity */
        RuntimeIdentity: {
            /** Version */
            version: string;
            /** Image */
            image: string;
        };
        /** SafetyRuleExpression */
        SafetyRuleExpression: {
            /** Scenario */
            scenario: string;
            /**
             * Expression
             * @description The rule as evaluated in that scenario.
             */
            expression: string;
        };
        /** Scale */
        Scale: {
            /** Raw Min */
            raw_min: number;
            /** Raw Max */
            raw_max: number;
            /** Eng Min */
            eng_min: number;
            /** Eng Max */
            eng_max: number;
        };
        /** Scenario */
        Scenario: {
            /** Id */
            id: string;
            /** Description */
            description: string;
            /** Duration S */
            duration_s: number;
            /**
             * Faults
             * @default []
             */
            faults: string[];
            /**
             * Actions
             * @default []
             */
            actions: (components["schemas"]["PressAction"] | components["schemas"]["SetAction"])[];
        };
        /** ScenarioSummary */
        ScenarioSummary: {
            /** Id */
            id: string;
            /** Description */
            description: string;
            /** Duration S */
            duration_s: number;
        };
        /** SensorFailureFault */
        SensorFailureFault: {
            /** Id */
            id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "sensor_failure";
            /** Description */
            description: string;
            /**
             * At S
             * @default 0
             */
            at_s: number;
            /** Target */
            target: string;
            /**
             * Reads
             * @enum {string}
             */
            reads: "low" | "high";
        };
        /** SetAction */
        SetAction: {
            /** At S */
            at_s: number;
            /** Set */
            set: string;
            /** Value */
            value: boolean | number;
        };
        /** StuckSensorFault */
        StuckSensorFault: {
            /** Id */
            id: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "stuck_sensor";
            /** Description */
            description: string;
            /**
             * At S
             * @default 0
             */
            at_s: number;
            /** Target */
            target: string;
            /** Value */
            value: boolean | number;
        };
        /**
         * Table
         * @description The four Modbus tables (ADR-0004).
         * @enum {string}
         */
        Table: "discrete_inputs" | "coils" | "input_registers" | "holding_registers";
        /** TankParams */
        TankParams: {
            /** Capacity L */
            capacity_l: number;
            /**
             * Initial L
             * @default 0
             */
            initial_l: number;
        };
        /** TankSpec */
        TankSpec: {
            /** Id */
            id: string;
            /** Name */
            name?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "tank";
            params: components["schemas"]["TankParams"];
        };
        /** Timing */
        Timing: {
            /**
             * Step Ms
             * @default 50
             */
            step_ms: number;
            /**
             * Scan Ms
             * @default 20
             */
            scan_ms: number;
            /**
             * Poll Ms
             * @default 20
             */
            poll_ms: number;
            /**
             * Startup S
             * @default 2
             */
            startup_s: number;
        };
        /** ToolIdentity */
        ToolIdentity: {
            /** Name */
            name: string;
            /** Version */
            version: string;
        };
        /** ToolchainComponent */
        ToolchainComponent: {
            /** Name */
            name: string;
            /** Version */
            version: string;
            /**
             * Image
             * @description The pinned container image.
             */
            image: string;
        };
        /** ToolchainInfo */
        ToolchainInfo: {
            compiler: components["schemas"]["ToolchainComponent"];
            runtime: components["schemas"]["ToolchainComponent"];
        };
        /**
         * Trace
         * @description One scenario run (`trace.v1`).
         */
        Trace: {
            /**
             * Version
             * @default 1
             * @constant
             */
            version: 1;
            plant: components["schemas"]["TracePlant"];
            /** Scenario */
            scenario: string;
            /** Faults */
            faults: string[];
            /** Step Ms */
            step_ms: number;
            /** Duration Ms */
            duration_ms: number;
            /** T Ms */
            t_ms: number[];
            /** Signals */
            signals: components["schemas"]["TraceSignal"][];
            /** Events */
            events: (components["schemas"]["ActionEvent"] | components["schemas"]["FaultEvent"])[];
            /** Assertions */
            assertions: components["schemas"]["AssertionResult"][];
            /**
             * Outcome
             * @enum {string}
             */
            outcome: "passed" | "failed";
            provenance: components["schemas"]["Provenance"];
            stats: components["schemas"]["TraceStats"];
        };
        /** TraceFailure */
        TraceFailure: {
            /** Start Ms */
            start_ms: number;
            /**
             * End Ms
             * @description Exclusive.
             */
            end_ms: number;
            /** Message */
            message: string;
        };
        /** TracePlant */
        TracePlant: {
            /** Id */
            id: string;
            /**
             * Version
             * @description The plant's version hash, `sha256:` + 64 hex digits.
             */
            version: string;
        };
        /** TraceSignal */
        TraceSignal: {
            /**
             * Name
             * @description An I/O tag, or `<component>.<state>` for plant state.
             */
            name: string;
            /**
             * Kind
             * @enum {string}
             */
            kind: "input" | "output" | "state";
            /**
             * Type
             * @enum {string}
             */
            type: "BOOL" | "INT" | "REAL";
            /**
             * Source
             * @enum {string}
             */
            source: "operator" | "plant" | "plc";
            /** Iec Location */
            iec_location: string | null;
            /** Unit */
            unit: string | null;
            /**
             * Faulted
             * @description True when an active fault overrides or freezes it.
             */
            faulted: boolean;
            /**
             * Actual Signal
             * @description On a faulted signal, the state signal that carries what it should have read (trace-format.md §7); null otherwise.
             */
            actual_signal?: string | null;
            /**
             * Values
             * @description One value per entry of `t_ms`.
             */
            values: (boolean | number)[];
        };
        /** TraceStats */
        TraceStats: {
            /** Modbus Requests */
            modbus_requests: number;
            /** Late Steps */
            late_steps: number;
            /**
             * Scan Count
             * @description Null: Runtime v4 does not expose a scan count.
             */
            scan_count: number | null;
        };
        /** TraceTiming */
        TraceTiming: {
            /** Step Ms */
            step_ms: number;
            /** Scan Ms */
            scan_ms: number;
            /** Poll Ms */
            poll_ms: number;
            /** Estop Budget Ms */
            estop_budget_ms: number;
        };
        /** ValveParams */
        ValveParams: {
            /** Flow Lps */
            flow_lps: number;
            /** Tank */
            tank: string;
            /**
             * Travel S
             * @default 0
             */
            travel_s: number;
        };
        /** ValveSpec */
        ValveSpec: {
            /** Id */
            id: string;
            /** Name */
            name?: string | null;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "valve";
            params: components["schemas"]["ValveParams"];
            bind: components["schemas"]["CommandBind"];
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    health_health_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HealthResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    compile_source_v1_toolchain_compile_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CompileRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CompileResult"];
                };
            };
            /** @description Source over 64 KiB, or body over the API limit */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too many compiles from this client; see Retry-After */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The compiler sandbox could not be started */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description The compile did not finish within its time limit */
            504: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    toolchain_info_v1_toolchain_info_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ToolchainInfo"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_plants_v1_plants_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlantList"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_plant_v1_plants__plant_id__get: {
        parameters: {
            query?: never;
            header?: {
                "if-none-match"?: string | null;
            };
            path: {
                plant_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PlantDetail"];
                };
            };
            /** @description Not modified (If-None-Match matched) */
            304: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description No such plant, scenario or reference trace */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    get_reference_trace_v1_plants__plant_id__reference_trace_get: {
        parameters: {
            query: {
                /** @description A scenario id of the plant. */
                scenario: string;
            };
            header?: never;
            path: {
                plant_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Trace"];
                };
            };
            /** @description No such plant, scenario or reference trace */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Validation error */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Error (see docs/specs/api-conventions.md) */
            default: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
}
