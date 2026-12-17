import { loader } from "@monaco-editor/react";

import { registerStLanguage, type MonacoApi } from "../register-st";

let pending: Promise<MonacoApi> | null = null;

/**
 * Load Monaco from the app bundle (never the CDN that @monaco-editor/react defaults to, so the
 * editor works offline), register Structured Text and hand the instance to the React wrapper.
 * Browser only; the first call starts the load and later calls share it.
 */
export function loadMonaco(): Promise<MonacoApi> {
  pending ??= (async () => {
    self.MonacoEnvironment = {
      getWorker: () =>
        new Worker(new URL("./editor.worker.ts", import.meta.url), {
          type: "module",
          name: "monaco-editor-worker",
        }),
    };
    await import("./features");
    const monaco = await import("monaco-editor/editor/editor.api.js");
    registerStLanguage(monaco);
    loader.config({ monaco });
    return monaco;
  })();
  pending.catch(() => {
    pending = null;
  });
  return pending;
}
