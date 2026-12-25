import type { Run, Target, TargetStatus, Deployment } from "@aiplc/ts-contracts";

export function unavailable(
  run: Pick<
    Run,
    "status" | "program_id" | "program_sha256" | "plant_id" | "verification_level" | "scripted"
  >,
) {
  if (run.status !== "passed" || !run.program_id || !run.program_sha256)
    return "Only a passed run with a saved program can be deployed.";
  if (run.scripted !== false)
    return "Programs from a scripted or unrecorded model cannot be deployed.";
  if (run.plant_id === "wastewater-sbr")
    return "Run the program with the rig’s process times on wastewater-rig first.";
  if (run.verification_level !== "reference_plant")
    return "Verify against the target’s reference plant first.";
  return null;
}

export function statusWarnings(s: TargetStatus) {
  const messages: string[] = [];
  if (s.stale) messages.push("Site worker silent. The rig may still be running.");
  if (s.runtime === "unreachable" || s.runtime === "fault")
    messages.push("Check the runtime at the rig.");
  if (s.board === "no_signal")
    messages.push("No board signal. Check the link, emergency stop and normally closed inputs.");
  if (s.program === "other") messages.push("The runtime reports a different program.");
  return messages;
}

export function canStop(d: Pick<Deployment, "status">) {
  return ["requested", "approved", "deploying", "running"].includes(d.status);
}

// The API lists unassigned electrical fields even for a simulated board, which has no pins.
export function missingWiring(target: Pick<Target, "profile" | "blank_values">) {
  const board = target.profile.board;
  const simulated =
    board && typeof board === "object" && "type" in board && board.type === "simulated";
  return !simulated && target.blank_values.length > 0;
}
