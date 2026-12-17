// Zoralogic compiler driver for STruC++.
//
// Reads one JSON request from stdin and writes one JSON document to stdout. The program never
// reaches a command line or a shell. Runs inside the throwaway compile sandbox; see README.md.
//
//   driver check    {"source"}           diagnostics only
//   driver bundle   {"source"}           diagnostics, plus the C++ sources and runtime headers
//                                        OpenPLC Runtime v4 builds (packages/plc zips them)
//   driver test     {"source", "tests"}  run STruC++'s ST unit-test runner (needs exec tmpfs)
//   driver version                       compiler version
//
// Output: {compiler: {name, version}, success, diagnostics: [...], formatted, files?, test?}
// Every diagnostic keeps the compiler's own message; `formatted` is the compiler's own
// gcc-style rendering, kept verbatim.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  buildSourceMap,
  compile,
  discoverStlibs,
  findBundledLibsDir,
  findRuntimeIncludeDir,
  formatDiagnostic,
} from "strucpp/node";

const require = createRequire(import.meta.url);
const COMPILER_VERSION = require("strucpp/package.json").version;
const SOURCE_FILE = "program.st";
const TEST_FILE = "tests.st";
const MAX_INPUT_BYTES = 256 * 1024;
const MAX_TEST_OUTPUT_BYTES = 256 * 1024;
const CLI = require.resolve("strucpp/dist/node/cli.js");

function emit(document, exitCode = 0) {
  process.stdout.write(JSON.stringify(document));
  process.exitCode = exitCode;
}

function toDiagnostic(entry) {
  const location = (value) => (Number.isFinite(value) && value > 0 ? value : null);
  return {
    line: location(entry.line),
    column: location(entry.column),
    end_line: location(entry.endLine),
    end_column: location(entry.endColumn),
    severity: entry.severity,
    code: entry.code ?? null,
    message: entry.message,
  };
}

function main() {
  const mode = process.argv[2];
  const compiler = { name: "strucpp", version: COMPILER_VERSION };
  if (mode === "version") return emit({ compiler });
  if (mode !== "check" && mode !== "bundle" && mode !== "test") {
    return emit({ compiler, error: `unknown mode: ${mode ?? "(none)"}` }, 2);
  }

  const raw = readFileSync(0);
  if (raw.length > MAX_INPUT_BYTES) {
    return emit({ compiler, error: "request too large" }, 2);
  }
  let request;
  try {
    request = JSON.parse(raw.toString("utf8"));
  } catch {
    return emit({ compiler, error: "request is not JSON" }, 2);
  }
  const source = request.source;
  if (typeof source !== "string") {
    return emit({ compiler, error: "source must be a string" }, 2);
  }
  if (mode === "test") {
    if (typeof request.tests !== "string") {
      return emit({ compiler, error: "tests must be a string" }, 2);
    }
    return emit({ compiler, ...runTests(source, request.tests) });
  }

  const result = compile(source, {
    fileName: SOURCE_FILE,
    headerFileName: "generated.hpp",
    debug: true,
    lineMapping: true,
    libraries: discoverStlibs(findBundledLibsDir()),
  });

  const entries = [...result.errors, ...result.warnings];
  const sourceMap = buildSourceMap([{ fileName: SOURCE_FILE, source }]);
  const formatted = entries
    .map((entry) =>
      formatDiagnostic({ file: SOURCE_FILE, ...entry }, sourceMap, { enableColor: false }),
    )
    .join("\n");

  const document = {
    compiler,
    success: result.success,
    diagnostics: entries.map(toDiagnostic),
    formatted,
  };

  if (mode === "bundle" && result.success) {
    const files = {};
    if (result.cppFiles && result.cppFiles.length > 0) {
      for (const file of result.cppFiles) files[file.name] = file.content;
    } else {
      files["generated.cpp"] = result.cppCode;
    }
    files["generated.hpp"] = result.headerCode;
    if (result.libraryHeader) files[result.libraryHeader.name] = result.libraryHeader.content;
    if (result.debugTableCpp !== undefined) files["generated_debug.cpp"] = result.debugTableCpp;
    if (result.debugMap !== undefined) files["debug-map.json"] = JSON.stringify(result.debugMap);
    const includeDir = findRuntimeIncludeDir();
    for (const name of readdirSync(includeDir).sort()) {
      if (name.endsWith(".hpp") || name.endsWith(".h")) {
        files[`strucpp_runtime/include/${name}`] = readFileSync(join(includeDir, name), "utf8");
      }
    }
    document.files = files;
  }

  emit(document);
}

// STruC++'s test runner lives in its CLI: it compiles the program and the tests to C++, builds a
// native runner with g++ and executes it. Arguments are fixed file names, never user text.
function runTests(source, tests) {
  const workDir = mkdtempSync(join(tmpdir(), "strucpp-test-"));
  writeFileSync(join(workDir, SOURCE_FILE), source);
  writeFileSync(join(workDir, TEST_FILE), tests);
  try {
    const output = execFileSync(process.execPath, [CLI, SOURCE_FILE, "--test", TEST_FILE], {
      cwd: workDir,
      encoding: "utf8",
      maxBuffer: MAX_TEST_OUTPUT_BYTES,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { success: true, test: { passed: true, exit_code: 0, output } };
  } catch (error) {
    const output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
    return {
      success: false,
      test: {
        passed: false,
        exit_code: typeof error.status === "number" ? error.status : null,
        output,
      },
    };
  }
}

main();
