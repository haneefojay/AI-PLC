import type * as Monaco from "monaco-editor/editor/editor.api.js";

import {
  ST_LANGUAGE_ID,
  ST_SNIPPETS,
  stLanguageConfiguration,
  stMonarchLanguage,
} from "./st-language";

export type MonacoApi = typeof Monaco;

const registered = new WeakSet<object>();

/** Register Structured Text (grammar, brackets, folding, snippets) once per Monaco instance. */
export function registerStLanguage(monaco: MonacoApi): void {
  if (registered.has(monaco.languages)) return;
  registered.add(monaco.languages);

  monaco.languages.register({
    id: ST_LANGUAGE_ID,
    extensions: [".st"],
    aliases: ["Structured Text", "IEC 61131-3 ST"],
  });
  monaco.languages.setMonarchTokensProvider(ST_LANGUAGE_ID, stMonarchLanguage);
  monaco.languages.setLanguageConfiguration(ST_LANGUAGE_ID, stLanguageConfiguration);
  monaco.languages.registerCompletionItemProvider(ST_LANGUAGE_ID, {
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range = new monaco.Range(
        position.lineNumber,
        word.startColumn,
        position.lineNumber,
        word.endColumn,
      );
      return {
        suggestions: ST_SNIPPETS.map((snippet) => ({
          label: snippet.label,
          kind: monaco.languages.CompletionItemKind.Snippet,
          detail: snippet.detail,
          documentation: snippet.body.replace(/\$\{\d+:?([^}]*)\}/g, "$1"),
          insertText: snippet.body,
          insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          range,
        })),
      };
    },
  });
}
