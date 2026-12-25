import { Suspense } from "react";
import { Deployments } from "@/components/deploy/deployments";
export const metadata = { title: "Deployments · Zoralogic" };
export default function Page() {
  return (
    <Suspense>
      <Deployments />
    </Suspense>
  );
}
