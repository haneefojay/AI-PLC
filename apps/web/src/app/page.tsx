import { apiUrl } from "@/lib/api/url";

// Placeholder until the application shell is designed (frontend roadmap, F0).
export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-3 px-6">
      <h1 className="text-2xl font-semibold">Zoralogic</h1>
      <p>Describe a process. Get PLC logic that has been verified in simulation.</p>
      <p className="font-mono text-sm opacity-70">API: {apiUrl("/health")}</p>
    </main>
  );
}
