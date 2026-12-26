import type { PlantState } from "@aiplc/ts-contracts";

export type Changes = Record<string, string>;
export interface Parameter {
  key: string;
  name: string;
  label: string;
  unit: string;
  value: string;
  bounds: string;
  options?: string[];
  error?: string;
}

const units: Record<string, string> = { s: "s", lps: "L/s", l: "L", pct: "%", ntu: "NTU" };
function describe(name: string) {
  if (name === "rate_per_s") return { label: "Rate", unit: "units/s" };
  const words = name.split("_");
  const unit = units[words.at(-1)!] ?? "";
  if (unit) words.pop();
  const title = words.join(" ");
  return { label: title[0].toUpperCase() + title.slice(1), unit };
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Read only the catalogue's local component and parameter references. Never load external schemas. */
function parameters(catalogue: unknown, type: string) {
  const defs = object(object(catalogue).$defs);
  const resolve = (node: unknown) => {
    const schema = object(node);
    const ref = schema.$ref;
    return typeof ref === "string" && ref.startsWith("#/$defs/")
      ? object(defs[ref.slice(8)])
      : schema;
  };
  const choices = object(defs.component).oneOf;
  if (!Array.isArray(choices)) return null;
  const component = choices
    .map(resolve)
    .find((c) => object(object(c.properties).type).const === type);
  const schema = object(object(component?.properties).params);
  if (!schema.properties) return null;
  return Object.entries(object(schema.properties)).flatMap(([name, node]) => {
    if (["tank", "into", "from"].includes(name)) return [];
    const rule = resolve(node);
    return [
      { name, rule, required: Array.isArray(schema.required) && schema.required.includes(name) },
    ];
  });
}

function validate(rule: Record<string, unknown>, value: string, optional: boolean) {
  if (Array.isArray(rule.enum)) {
    const options = rule.enum.filter((x): x is string => typeof x === "string");
    return {
      options,
      bounds: "",
      error: options.includes(value) ? undefined : "Choose a listed value.",
    };
  }
  const min = typeof rule.minimum === "number" ? rule.minimum : undefined;
  const above = typeof rule.exclusiveMinimum === "number" ? rule.exclusiveMinimum : undefined;
  const max = typeof rule.maximum === "number" ? rule.maximum : undefined;
  const bounds = [
    min !== undefined ? `≥ ${min}` : above !== undefined ? `> ${above}` : "",
    max !== undefined ? `≤ ${max}` : "",
  ]
    .filter(Boolean)
    .join(", ");
  const n = Number(value);
  const valid =
    (optional && value === "") ||
    (value.trim() !== "" &&
      Number.isFinite(n) &&
      (min === undefined || n >= min) &&
      (above === undefined || n > above) &&
      (max === undefined || n <= max));
  return { bounds, error: valid ? undefined : "Enter a number within the limits." };
}

/** Display the server's effective defaults, but PATCH the original arguments with just the edits.
 * Sending the normalised model would introduce nulls and change the topology. */
export function prepareEdit(state: PlantState, catalogue: unknown, changes: Changes) {
  const components = state.components?.slice() ?? [];
  const groups = new Map<string, Parameter[]>();
  let valid = true;
  const parts = state.detail?.definition.components ?? [];
  if (!parts.length || parts.length !== components.length) return null;
  for (const [index, part] of parts.entries()) {
    const raw = components[index];
    const fields = parameters(catalogue, part.type);
    if (!fields || raw.id !== part.id || raw.type !== part.type) return null;
    const params = { ...object(raw.params) };
    const rows: Parameter[] = [];
    for (const { name, rule, required } of fields) {
      if (rule.type !== "number" && !Array.isArray(rule.enum)) return null;
      const key = `${part.id}.${name}`;
      const current = object(part.params)[name];
      const value = changes[key] ?? String(current ?? "");
      const check = validate(rule, value, !required && current == null);
      if (check.error) valid = false;
      rows.push({ key, name, value, ...describe(name), ...check });
      if (key in changes && !check.error) {
        if (value === "") delete params[name];
        else params[name] = Array.isArray(rule.enum) ? value : Number(value);
        components[index] = { ...raw, params };
      }
    }
    const effective = { ...object(part.params), ...params };
    // Cross-field constraints from the simulator loader, beyond the per-field JSON Schema.
    if (
      (part.type === "tank" || part.type === "settling_tank") &&
      Number(effective.initial_l) > Number(effective.capacity_l)
    ) {
      const field = rows.find((f) => f.name === "initial_l");
      if (field) field.error = "Initial volume cannot exceed capacity.";
      valid = false;
    }
    if (part.type === "level_switch") {
      const edge =
        Number(effective.at_pct) +
        (effective.true_when === "above" ? -1 : 1) * Number(effective.hysteresis_pct);
      if (edge < 0 || edge > 100) {
        const field = rows.find((f) => f.name === "hysteresis_pct");
        if (field) field.error = "Keep the hysteresis band within 0–100 %.";
        valid = false;
      }
    }
    groups.set(part.id, rows);
  }
  return { components, groups, valid };
}
