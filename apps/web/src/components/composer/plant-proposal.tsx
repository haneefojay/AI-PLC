"use client";

import type { PlantDetail, SpecVersion } from "@aiplc/ts-contracts";
import { LockIcon, TriangleAlertIcon } from "lucide-react";
import { useId, useMemo } from "react";

import { SpecEditor } from "@/components/agent/spec-editor";
import { ErrorState } from "@/components/domain/error-state";
import { plantModel } from "@/components/plant/plant-model";
import { PlantView } from "@/components/plant/plant-view";
import { TraceStore } from "@/components/trace/trace-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

import type { Parameter } from "./parameters";
import type { Proposal } from "./use-proposal";

const preview = TraceStore.empty().getSnapshot();

function PlantParameters({
  id,
  fields,
  onChange,
}: {
  id: string;
  fields: Parameter[];
  onChange?: (key: string, value: string) => void;
}) {
  const prefix = useId();
  return (
    <fieldset className="min-w-0 border-t border-border py-2">
      <legend className="pr-2 font-mono text-title-sm break-all">{id}</legend>
      {!fields.length && <p className="text-body-sm text-fg-muted">No adjustable parameters</p>}
      {fields.map((field) => {
        const input = prefix + field.key;
        return (
          <div
            key={field.key}
            className="grid grid-cols-[minmax(0,1fr)_minmax(5rem,8rem)_3.5rem] items-center gap-x-2 py-1"
          >
            <label htmlFor={onChange ? input : undefined} className="text-body-md">
              <span className="sr-only">{id} </span>
              {field.label}
              <span id={input + "-range"} className="block font-mono text-code-sm text-fg-muted">
                {field.bounds}
              </span>
            </label>
            {!onChange ? (
              <span className="text-right font-mono">{field.value || "Default"}</span>
            ) : field.options ? (
              <select
                id={input}
                value={field.value}
                className="h-8 rounded-sm border border-border-strong bg-panel px-1"
                onChange={(e) => onChange(field.key, e.target.value)}
              >
                {field.options.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            ) : (
              <Input
                type="number"
                inputMode="decimal"
                step="any"
                id={input}
                className="scroll-m-2 text-right font-mono"
                aria-invalid={!!field.error}
                aria-describedby={
                  input + "-range " + input + "-unit" + (field.error ? " " + input + "-error" : "")
                }
                value={field.value}
                onChange={(e) => onChange(field.key, e.target.value)}
              />
            )}
            <span id={input + "-unit"} className="font-mono text-code-md">
              {field.unit}
            </span>
            {field.error && (
              <p
                id={input + "-error"}
                role="alert"
                className="col-span-full text-body-sm text-danger-text"
              >
                {field.error}
              </p>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}

function Checks({ detail }: { detail: PlantDetail }) {
  return (
    <div className="space-y-2 text-body-sm">
      <h4 className="text-title-sm">Process assertions</h4>
      {detail.definition.assertions.map((a) => (
        <p key={a.id}>
          <code>{a.id}</code> · {a.text}
          <code className="block break-words text-fg-muted">{a.expression}</code>
        </p>
      ))}
      <h4 className="flex items-center gap-1 text-title-sm">
        <LockIcon aria-hidden className="size-3.5" />
        Fixed safety rules · locked
      </h4>
      {detail.safety_rules.map((r) => (
        <p key={r.id}>
          <code>{r.id}</code> · {r.text}
        </p>
      ))}
      <h4 className="text-title-sm">Scenarios and faults</h4>
      {detail.definition.scenarios.map((s) => (
        <p key={s.id}>
          <code>{s.id}</code> · {s.description} <code>{s.duration_s} s</code>
        </p>
      ))}
      {detail.definition.faults.map((f) => (
        <p key={f.id}>
          <code>{f.id}</code> · {"target" in f && <code>{f.target} </code>}
          {f.description}
        </p>
      ))}
    </div>
  );
}

export function PlantProposal({
  proposal: p,
  versions,
  readOnly,
  online,
  onReplace,
}: {
  proposal: Proposal;
  versions: readonly SpecVersion[];
  readOnly: boolean;
  online: boolean;
  onReplace?: () => void;
}) {
  const { state, edit, failure } = p;
  const detail = state?.detail;
  const model = useMemo(() => detail && plantModel(detail.definition), [detail]);
  const index = versions.findIndex((v) => v.id === state?.spec_version_id);
  const version = versions[index];
  const locked = state?.status === "confirmed";
  const status = locked
    ? "Plant confirmed"
    : p.job === "confirm"
      ? "Confirming…"
      : p.job === "save"
        ? "Saving…"
        : p.dirty
          ? "Changes not saved"
          : "Plant draft saved";
  const canEdit =
    !readOnly &&
    !locked &&
    !p.conflict &&
    !p.read.isError &&
    !p.read.isFetching &&
    p.job !== "confirm" &&
    p.job !== "propose";
  return (
    <section aria-label="Plant proposal" className="min-w-0 space-y-3 p-3">
      <h3 className="flex flex-wrap items-center gap-2 text-headline-md">
        {locked && <LockIcon aria-hidden className="size-4" />}
        {locked ? "Confirmed plant" : "Plant proposal"}
        {version && ` · Spec v${index + 1}`}
        {detail && (
          <span role="status" className="text-body-sm text-fg-muted">
            {status} · r{state.revision}
          </span>
        )}
      </h3>
      <p className="text-body-sm">
        Level 2 uses closed-loop simulation with injected faults. The same misunderstanding in the
        program and model can pass the checks. Review the model against your process.
      </p>
      {!online && <p role="status">Offline · Changes cannot be saved.</p>}
      {p.read.isError && (
        <ErrorState
          title="Could not load the plant"
          error={p.read.error}
          onRetry={() => void p.read.refetch()}
        />
      )}
      {p.conflict && !failure && (
        <p role="alert">The plant changed elsewhere. Reload to review the latest version.</p>
      )}
      {failure && (
        <ErrorState
          title={
            p.conflict
              ? "The plant changed elsewhere"
              : failure.job === "save"
                ? "Could not save the parameters"
                : failure.job === "propose"
                  ? "Could not request a plant"
                  : "Could not confirm the plant"
          }
          error={failure.error}
          onRetry={
            failure.job === "save" && online && !p.conflict ? () => void p.write("save") : undefined
          }
          retrying={!!p.job}
        />
      )}
      {(p.conflict || (p.dirty && !readOnly)) && (
        <Button
          size="sm"
          variant="outline"
          disabled={!!p.job || !online || p.read.isFetching}
          onClick={() => void p.reload()}
        >
          {p.dirty ? "Discard edits and reload plant" : "Reload plant"}
        </Button>
      )}
      {p.read.isPending && <Skeleton className="h-16" aria-label="Loading the plant" />}
      {state?.status === "empty" && !p.job && (
        <p>
          Choose Propose plant to request a model for this specification. No simulation starts until
          you confirm it.
        </p>
      )}
      {state?.spec_version_id && state.spec_version_id !== versions.at(-1)?.id && (
        <p className="text-warning-text">
          This plant belongs to an earlier specification. Request a new proposal for the current
          version.
        </p>
      )}
      {(state?.status === "proposing" || p.job === "propose") && (
        <p role="status">Proposing a plant from the confirmed specification…</p>
      )}
      {state?.status === "failed" && (
        <p role="alert" className="flex gap-1 text-danger-text">
          <TriangleAlertIcon aria-hidden className="size-4 shrink-0" />
          The proposal failed. Check the specification and try again.
        </p>
      )}
      {detail && model && (
        <>
          <div className="rounded-sm bg-sunken p-2 text-body-sm">
            <p className="mb-1 text-label-md">Signal paths · {model.components.size} components</p>
            <div className="max-h-72 overflow-auto bg-panel">
              <PlantView plant={model} snapshot={preview} cursorMs={0} />
            </div>
          </div>
          <h4 className="text-title-sm">Parameters</h4>
          {p.catalogue.isError ? (
            <ErrorState
              title="Could not load parameter limits"
              error={p.catalogue.error}
              onRetry={() => void p.catalogue.refetch()}
            />
          ) : p.catalogue.isPending ? (
            <Skeleton className="h-20" />
          ) : !edit ? (
            <p role="alert">Parameter limits unavailable. Reload the plant before confirming.</p>
          ) : (
            Array.from(edit.groups, ([id, fields]) => (
              <PlantParameters
                key={id}
                id={id}
                fields={fields}
                onChange={canEdit ? p.change : undefined}
              />
            ))
          )}
          <Checks detail={detail} />
          {version && (
            <details>
              <summary className="cursor-pointer py-1.5 text-title-sm">
                Confirmed specification v{index + 1} · read-only
              </summary>
              <SpecEditor
                spec={version.spec}
                readOnly
                plantName={null}
                problems={[]}
                onEdit={() => {}}
              />
            </details>
          )}
          {onReplace && (
            <Button
              variant="outline"
              size="sm"
              disabled={!!p.job || p.dirty || !!p.blocked}
              onClick={onReplace}
            >
              Request another proposal
            </Button>
          )}
        </>
      )}
    </section>
  );
}
