import { DownloadIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { saveFile } from "@/lib/api/exports";

export function CsvButton({
  label,
  filename,
  content,
}: {
  label: string;
  filename: string;
  content: () => string;
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => saveFile(new Blob([content()], { type: "text/csv;charset=utf-8" }), filename)}
    >
      <DownloadIcon aria-hidden="true" />
      {label}
    </Button>
  );
}
