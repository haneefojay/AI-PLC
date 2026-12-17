import type { languages } from "monaco-editor/editor/editor.api.js";

/** Monaco language id for IEC 61131-3 Structured Text. */
export const ST_LANGUAGE_ID = "iec-st";

/** Declarations, control flow, configuration and word operators: shown in `fg` bold. */
export const ST_KEYWORDS = [
  "PROGRAM",
  "END_PROGRAM",
  "FUNCTION",
  "END_FUNCTION",
  "FUNCTION_BLOCK",
  "END_FUNCTION_BLOCK",
  "METHOD",
  "END_METHOD",
  "INTERFACE",
  "END_INTERFACE",
  "EXTENDS",
  "IMPLEMENTS",
  "VAR",
  "VAR_INPUT",
  "VAR_OUTPUT",
  "VAR_IN_OUT",
  "VAR_GLOBAL",
  "VAR_EXTERNAL",
  "VAR_TEMP",
  "VAR_ACCESS",
  "VAR_CONFIG",
  "END_VAR",
  "CONSTANT",
  "RETAIN",
  "NON_RETAIN",
  "PERSISTENT",
  "AT",
  "TYPE",
  "END_TYPE",
  "STRUCT",
  "END_STRUCT",
  "ARRAY",
  "OF",
  "REF_TO",
  "POINTER",
  "TO",
  "IF",
  "THEN",
  "ELSIF",
  "ELSE",
  "END_IF",
  "CASE",
  "END_CASE",
  "FOR",
  "BY",
  "DO",
  "END_FOR",
  "WHILE",
  "END_WHILE",
  "REPEAT",
  "UNTIL",
  "END_REPEAT",
  "EXIT",
  "CONTINUE",
  "RETURN",
  "CONFIGURATION",
  "END_CONFIGURATION",
  "RESOURCE",
  "ON",
  "END_RESOURCE",
  "TASK",
  "WITH",
  "R_EDGE",
  "F_EDGE",
  "AND",
  "OR",
  "XOR",
  "NOT",
  "MOD",
];

/** Elementary data types and the standard function blocks: `syn-type`. */
export const ST_TYPES = [
  "BOOL",
  "SINT",
  "INT",
  "DINT",
  "LINT",
  "USINT",
  "UINT",
  "UDINT",
  "ULINT",
  "REAL",
  "LREAL",
  "BYTE",
  "WORD",
  "DWORD",
  "LWORD",
  "TIME",
  "LTIME",
  "DATE",
  "LDATE",
  "TIME_OF_DAY",
  "TOD",
  "LTOD",
  "DATE_AND_TIME",
  "DT",
  "LDT",
  "STRING",
  "WSTRING",
  "CHAR",
  "WCHAR",
  "TON",
  "TOF",
  "TP",
  "CTU",
  "CTD",
  "CTUD",
  "R_TRIG",
  "F_TRIG",
  "SR",
  "RS",
];

export const ST_BOOLEANS = ["TRUE", "FALSE"];

/** Direct addresses (`%IX0.0`, `%QW1`, `%MD10`): design spec §5.3. */
export const ST_ADDRESS_PATTERN = /%[IQM][XBWDL]?\d+(?:\.\d+)*/;

/**
 * Monarch grammar. Token names are the ones the interface design names (§5.3); the theme in
 * `st-theme.ts` colours them. Keywords are case-insensitive, as IEC 61131-3 requires.
 */
export const stMonarchLanguage: languages.IMonarchLanguage = {
  ignoreCase: true,
  defaultToken: "",
  keywords: ST_KEYWORDS,
  types: ST_TYPES,
  booleans: ST_BOOLEANS,
  tokenizer: {
    root: [
      [/\(\*/, "comment", "@blockComment"],
      [/\/\*/, "comment", "@cComment"],
      [/\/\/.*$/, "comment"],
      // Time literals: T#5s, TIME#1h_30m, LT#-2.5ms. Units longest first so "ms" is not "m".
      [/\b(?:L?TIME|L?T)#-?(?:\d+(?:\.\d+)?(?:ms|us|ns|d|h|m|s)_?)+/i, "time"],
      [ST_ADDRESS_PATTERN, "address"],
      // Typed literals (INT#5, BOOL#1) and based integers (16#FF, 2#1010_0001).
      [/\b[A-Za-z_]\w*#[0-9A-Fa-f_.+-]+/, "number"],
      [/\b(?:2|8|16)#[0-9A-Fa-f_]+/, "number"],
      [/\b\d[\d_]*\.\d[\d_]*(?:[eE][+-]?\d+)?/, "number"],
      [/\b\d[\d_]*(?:[eE][+-]?\d+)?/, "number"],
      [/'/, "string", "@singleString"],
      [/"/, "string", "@doubleString"],
      [
        /[A-Za-z_]\w*/,
        {
          cases: {
            "@booleans": "boolean",
            "@keywords": "keyword",
            "@types": "type",
            "@default": "identifier",
          },
        },
      ],
      [/:=|=>|<=|>=|<>|\*\*|[=<>+\-*/&^]/, "operator"],
      [/[;:,.()[\]]/, "delimiter"],
      [/\s+/, ""],
    ],
    blockComment: [
      [/[^*(]+/, "comment"],
      [/\*\)/, "comment", "@pop"],
      [/[*(]/, "comment"],
    ],
    cComment: [
      [/[^*/]+/, "comment"],
      [/\*\//, "comment", "@pop"],
      [/[*/]/, "comment"],
    ],
    singleString: [
      [/\$[$'LNPRTlnprt]|\$[0-9A-Fa-f]{2}/, "string"],
      [/[^$']+/, "string"],
      [/'/, "string", "@pop"],
      [/\$/, "string"],
    ],
    doubleString: [
      [/\$[$"LNPRTlnprt]|\$[0-9A-Fa-f]{4}/, "string"],
      [/[^$"]+/, "string"],
      [/"/, "string", "@pop"],
      [/\$/, "string"],
    ],
  },
};

/** Pairs that open and close a foldable block (design spec §5.3). */
const FOLDING_PAIRS: [string, string][] = [
  ["VAR(?:_INPUT|_OUTPUT|_IN_OUT|_GLOBAL|_EXTERNAL|_TEMP|_ACCESS|_CONFIG)?", "END_VAR"],
  ["IF", "END_IF"],
  ["CASE", "END_CASE"],
  ["FOR", "END_FOR"],
  ["WHILE", "END_WHILE"],
  ["REPEAT", "END_REPEAT"],
  ["PROGRAM", "END_PROGRAM"],
  ["FUNCTION_BLOCK", "END_FUNCTION_BLOCK"],
  ["FUNCTION", "END_FUNCTION"],
  ["CONFIGURATION", "END_CONFIGURATION"],
  ["RESOURCE", "END_RESOURCE"],
  ["STRUCT", "END_STRUCT"],
  ["TYPE", "END_TYPE"],
];

const FOLD_START = new RegExp(
  `^\\s*(?:${FOLDING_PAIRS.map(([start]) => start).join("|")})\\b`,
  "i",
);
const FOLD_END = new RegExp(`^\\s*(?:${FOLDING_PAIRS.map(([, end]) => end).join("|")})\\b`, "i");

export const stLanguageConfiguration: languages.LanguageConfiguration = {
  comments: { lineComment: "//", blockComment: ["(*", "*)"] },
  brackets: [
    ["(", ")"],
    ["[", "]"],
  ],
  autoClosingPairs: [
    { open: "(", close: ")" },
    { open: "[", close: "]" },
    { open: "'", close: "'", notIn: ["string", "comment"] },
    { open: '"', close: '"', notIn: ["string", "comment"] },
    // No "(*" pair: Monaco cannot type over a two-character "*)", so typing a whole comment would
    // leave a stray "*)" behind. "(" closes itself and its ")" is typed over.
  ],
  surroundingPairs: [
    { open: "(", close: ")" },
    { open: "[", close: "]" },
    { open: "'", close: "'" },
  ],
  folding: { markers: { start: FOLD_START, end: FOLD_END } },
  indentationRules: {
    increaseIndentPattern:
      /^\s*(?:VAR\w*|IF\b.*\bTHEN|ELSIF\b.*\bTHEN|ELSE|CASE\b.*\bOF|FOR\b.*\bDO|WHILE\b.*\bDO|REPEAT|PROGRAM\b.*|FUNCTION_BLOCK\b.*|FUNCTION\b.*|STRUCT)\s*(?:\(\*.*\*\))?\s*$/i,
    decreaseIndentPattern: /^\s*(?:END_\w+|ELSIF|ELSE|UNTIL)\b/i,
  },
  wordPattern: /(-?\d*\.\d\w*)|([^\s`~!@#^&*()\-=+[{\]}\\|;:'",.<>/?]+)/g,
};

export interface StSnippet {
  /** What the engineer types, then Ctrl Space. */
  label: string;
  detail: string;
  /** Monaco snippet syntax: `${1:name}` placeholders. */
  body: string;
}

/** Snippets for common blocks (design spec §5.3): `ton`, `tof`, `ctu`, `case`, `if`, `var`. */
export const ST_SNIPPETS: StSnippet[] = [
  {
    label: "ton",
    detail: "On-delay timer call",
    body: "${1:t_delay}(IN := ${2:condition}, PT := T#${3:5s});\n${4:output} := ${1:t_delay}.Q;",
  },
  {
    label: "tof",
    detail: "Off-delay timer call",
    body: "${1:t_off}(IN := ${2:condition}, PT := T#${3:5s});\n${4:output} := ${1:t_off}.Q;",
  },
  {
    label: "ctu",
    detail: "Up counter call",
    body: "${1:counter}(CU := ${2:pulse}, R := ${3:reset}, PV := ${4:10});\n${5:done} := ${1:counter}.Q;",
  },
  {
    label: "case",
    detail: "CASE step machine",
    body: "CASE ${1:step} OF\n  0:\n    ${2}\n  1:\n    ${3}\nELSE\n  ${1:step} := 0;\nEND_CASE;",
  },
  { label: "if", detail: "IF … END_IF", body: "IF ${1:condition} THEN\n  ${2}\nEND_IF;" },
  { label: "var", detail: "VAR … END_VAR block", body: "VAR\n  ${1:name} : ${2:BOOL};\nEND_VAR" },
];
