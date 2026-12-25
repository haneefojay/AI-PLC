"use client";
import { missingWiring } from "./policy";
import type { Target } from "@aiplc/ts-contracts";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { rigKey, saveProfile, targetQuery } from "@/lib/api/deploy";
import { formatDateTime } from "@/lib/time";
import { Issue, Loading, RigShell, TargetHealth, person, useSiteAccess } from "./shared";

function ProfileEditor({ target }: { target?: Target }) {
  const [text, setText] = useState(target ? JSON.stringify(target.profile, null, 2) : "");
  const [reading, setReading] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const cache = useQueryClient();
  const save = useMutation({
    mutationFn: (profile: Target["profile"]) => saveProfile(profile, target?.id),
    onSuccess: () => cache.invalidateQueries({ queryKey: rigKey }),
  });
  async function submit() {
    setReading(true);
    try {
      const { parse } = await import("yaml");
      const profile: unknown = parse(text, { maxAliasCount: 0 });
      if (!profile || typeof profile !== "object" || Array.isArray(profile)) throw new Error();
      setInvalid(false);
      save.mutate(profile as Target["profile"]);
    } catch {
      setInvalid(true);
    } finally {
      setReading(false);
    }
  }
  return (
    <details className="border border-border bg-panel p-3">
      <summary className="cursor-pointer text-label-md">
        {target ? "Change target profile" : "Register a target"}
      </summary>
      <p className="my-2">
        Paste the site’s reviewed profile in YAML or JSON. Leave unknown wiring values blank (null).
        Runtime addresses and credentials belong in site settings.
      </p>
      <label className="text-label-md">
        Target profile
        <Textarea
          className="mt-1 h-52 font-mono text-code-sm"
          spellCheck={false}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setInvalid(false);
            save.reset();
          }}
          disabled={reading || save.isPending}
        />
      </label>
      {invalid ? <p role="alert">Enter one valid YAML or JSON object without aliases.</p> : null}
      <Issue error={save.error} title="Profile not saved" />
      <Button
        className="mt-2"
        variant="action"
        disabled={!text.trim() || reading || save.isPending}
        onClick={() => void submit()}
      >
        {target ? "Save new version" : "Register target"}
      </Button>
      {save.data ? <p role="status">Saved version {save.data.version}.</p> : null}
    </details>
  );
}
export function Targets() {
  const { org, site, canManage, admin, wide, local } = useSiteAccess();
  const query = useInfiniteQuery({ ...targetQuery(org), enabled: !!org });
  const targets = query.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <RigShell title="Targets">
      <p>Each site has one controller. Status updates every five seconds.</p>
      <Issue error={site.error} title="Could not confirm site access" />
      {site.data ? (
        <p className="text-fg-muted">
          {local
            ? "At site " + site.data.site_id
            : "Off site. Registration and approval require the computer at the rig."}
          {!admin
            ? " Only owners and administrators can change targets."
            : !wide
              ? " Open on a larger display to change a profile."
              : ""}
        </p>
      ) : null}
      {canManage && !site.data?.target_id ? <ProfileEditor key={org} /> : null}
      <Issue error={query.error} />
      {query.isPending ? (
        <Loading />
      ) : query.data && !targets.length ? (
        <p>No targets registered for this organisation.</p>
      ) : null}
      {targets.map((t) => (
        <section key={t.id} className="grid min-w-0 gap-3 border border-border bg-panel p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-headline-md">
              {String(t.profile.name)} · v{t.version}
            </h2>
            <Button asChild size="sm" variant="outline">
              <Link href={"/deployments?target=" + t.id}>View deployments</Link>
            </Button>
          </div>
          <p className="text-fg-muted">
            Site {t.site_id} · {String(t.profile.plant)} · Updated by {person(t.changed_by)} on{" "}
            {formatDateTime(t.created_at)}
          </p>
          <TargetHealth org={org} id={t.id} />
          {missingWiring(t) ? (
            <p className="bg-warning-surface p-2 text-warning-text">
              Deployment blocked. Missing wiring values: {t.blank_values.join(", ")}
            </p>
          ) : null}
          <details>
            <summary className="cursor-pointer text-label-md">Profile and I/O map</summary>
            <p className="font-mono text-code-sm">{t.profile_sha256}</p>
            <pre className="max-h-80 overflow-auto bg-sunken p-2 text-code-sm">
              {JSON.stringify(t.profile, null, 2)}
            </pre>
          </details>
          {canManage && site.data?.target_id === t.id ? (
            <ProfileEditor key={t.version} target={t} />
          ) : null}
        </section>
      ))}
      {query.hasNextPage ? (
        <Button
          variant="outline"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          More targets
        </Button>
      ) : null}
    </RigShell>
  );
}
