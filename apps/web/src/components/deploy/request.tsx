"use client";
import { unavailable, missingWiring } from "./policy";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DraftLabel } from "@/components/domain/draft-label";
import { levelWords } from "@/components/run/verification-report";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { requestDeployment, rigKey, targetQuery } from "@/lib/api/deploy";
import { runQuery } from "@/lib/api/runs";
import { type Access, detailUrl, Issue, Loading, TargetHealth } from "./shared";

export function Request({ runId, access }: { runId: string; access: Access }) {
  const router = useRouter();
  const cache = useQueryClient();
  const run = useQuery(runQuery(runId));
  const targets = useInfiniteQuery(targetQuery(access.org));
  const [selected, setSelected] = useState("");
  const options = targets.data?.pages.flatMap((p) => p.items) ?? [];
  const target = options.find((t) => t.id === selected);
  const request = useMutation({
    mutationFn: (id: string) => requestDeployment(runId, id),
    onSuccess: (d) => {
      void cache.invalidateQueries({ queryKey: rigKey });
      router.replace(detailUrl(d.id));
    },
  });
  const r = run.data;
  if (!r)
    return run.isPending ? <Loading /> : <Issue title="Could not load the run" error={run.error} />;
  const reason = unavailable(r);
  return (
    <section className="grid gap-3 border border-border bg-panel p-3">
      <h2 className="text-headline-md">Review &amp; approve · Request deployment</h2>
      <DraftLabel />
      <p>
        {r.status} · {levelWords(r.verification_level)} · {r.plant_id} ·{" "}
        <Link href={"/reports/" + runId} className="underline">
          Verification report
        </Link>
      </p>
      <p className="font-mono text-code-sm">{r.program_sha256}</p>
      {reason || !access.wide ? (
        <p>{reason ?? "Open on a larger screen to request deployment."}</p>
      ) : (
        <>
          <p>
            The site checks compatibility when you request deployment. An owner or administrator
            must approve at the rig before the controller changes.
          </p>
          <Issue title="Could not load targets" error={targets.error} />
          {targets.isPending ? (
            <Loading />
          ) : options.length ? (
            <Select
              value={selected}
              disabled={request.isPending}
              onValueChange={(v) => {
                setSelected(v);
                request.reset();
              }}
            >
              <SelectTrigger aria-label="Target" className="w-full">
                <SelectValue placeholder="Choose a target" />
              </SelectTrigger>
              <SelectContent>
                {options.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {String(t.profile.name)} · {t.site_id} · v{t.version}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : targets.data ? (
            <p>
              No targets registered.{" "}
              <Link className="underline" href="/targets">
                Open targets
              </Link>
            </p>
          ) : null}
          {targets.hasNextPage ? (
            <Button
              variant="outline"
              disabled={targets.isFetchingNextPage}
              onClick={() => void targets.fetchNextPage()}
            >
              More targets
            </Button>
          ) : null}
          {target ? (
            <>
              <TargetHealth org={access.org} id={target.id} />
              {target.profile.plant !== r.plant_id ? (
                <p>
                  Verify this program against {String(target.profile.plant)} before requesting
                  deployment.
                </p>
              ) : missingWiring(target) ? (
                <p>
                  Complete the wiring profile first. Missing values:{" "}
                  {target.blank_values.join(", ")}
                </p>
              ) : (
                <Button
                  className="justify-self-start"
                  disabled={request.isPending || request.isSuccess}
                  onClick={() => request.mutate(target.id)}
                >
                  Request deployment
                </Button>
              )}
            </>
          ) : null}
          <Issue title="Could not request deployment" error={request.error} />
        </>
      )}
    </section>
  );
}
