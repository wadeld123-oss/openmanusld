import { useEffect, useState } from "react";
import { api, type InstanceInfo } from "@/state/store";

/** Mac's engines, read through this window. Kept here, never written into this computer's own engine list. */
let cached: InstanceInfo[] | null = null;

function asInstance(value: unknown): InstanceInfo | null {
  if (!value || typeof value !== "object") return null;
  const row = value as InstanceInfo;
  if (typeof row.instanceId !== "string" || !row.instanceId.trim() || row.instanceId.length > 128) return null;
  if (typeof row.displayName !== "string" || !row.displayName.trim()) return null;
  if (!row.models || !Array.isArray(row.models.options)) return null;
  if (!row.snapshot || (row.snapshot.state !== "available" && row.snapshot.state !== "unavailable")) return null;
  return row;
}

export async function loadPlaceInstances(): Promise<readonly InstanceInfo[]> {
  const body = await api<{ instances?: unknown }>("/api/places/cloud/instances");
  const instances = Array.isArray(body?.instances) ? body.instances.flatMap((row) => { const instance = asInstance(row); return instance ? [instance] : []; }) : [];
  cached = instances;
  return instances;
}

/** `active`: a Mac bot is on screen, or the model menu is open. The list is asked once and kept. */
export function usePlaceInstances(active: boolean): { instances: readonly InstanceInfo[]; loading: boolean } {
  const [state, setState] = useState<{ instances: readonly InstanceInfo[]; loading: boolean }>({ instances: cached ?? [], loading: active && cached === null });
  useEffect(() => {
    if (!active) return;
    let live = true;
    if (cached === null) setState((current) => ({ ...current, loading: true }));
    void loadPlaceInstances().then(
      (instances) => { if (live) setState({ instances, loading: false }); },
      () => { if (live) setState((current) => ({ instances: current.instances, loading: false })); },
    );
    return () => { live = false; };
  }, [active]);
  return active ? state : { instances: cached ?? [], loading: false };
}
