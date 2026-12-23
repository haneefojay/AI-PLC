import type { Metadata } from "next";
import { Suspense } from "react";

import { ReportRoute } from "@/components/report/report-page";

export const metadata: Metadata = {
  title: "Verification report · Zoralogic",
  description: "The stored result of one verification run, with its trace and its program.",
};

// `/reports/[run]` (frontend roadmap F7, design spec §16.2), for members of the organisation.
export default function ReportPage(props: PageProps<"/reports/[run]">) {
  return (
    <Suspense>
      <ReportRoute params={props.params} />
    </Suspense>
  );
}
