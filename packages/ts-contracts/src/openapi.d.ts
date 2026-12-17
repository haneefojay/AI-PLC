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
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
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
}
