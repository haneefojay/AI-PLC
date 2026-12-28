import Link from "next/link";

function documentFrom(source: string) {
  const [heading, ...paragraphs] = source.trim().split(/\r?\n\r?\n/);
  const title = heading.replace(/^# /, "");
  const version = title.match(/\d{4}-\d\d-\d\d$/)?.[0];
  if (!version) throw new Error("Policy heading must end with its version");
  return { title, version, paragraphs };
}

// Build from the reviewed repository texts. Never send a version learned only from Me.
export const terms = documentFrom(process.env.ZL_TERMS!);
export const privacy = documentFrom(process.env.ZL_PRIVACY!);

export function PolicyText({ document: doc }: { document: typeof terms }) {
  return (
    <article className="grid gap-3">
      <h2 className="text-title-md">{doc.title}</h2>
      {doc.paragraphs.map((text) => (
        <p className="leading-6" key={text}>
          {text.split("[privacy notice](privacy.md)").map((part, i) =>
            i === 0 ? (
              part
            ) : (
              <span key={i}>
                <Link href="/privacy" className="underline">
                  privacy notice
                </Link>
                {part}
              </span>
            ),
          )}
        </p>
      ))}
    </article>
  );
}

export function PolicyLinks() {
  return (
    <nav aria-label="Policies" className="flex flex-wrap gap-4">
      <Link href="/terms" className="underline">
        Terms of use
      </Link>
      <Link href="/privacy" className="underline">
        Privacy notice
      </Link>
    </nav>
  );
}

export function PolicyPage({ kind }: { kind: "terms" | "privacy" }) {
  const doc = kind === "terms" ? terms : privacy;
  return (
    <main className="mx-auto grid max-w-180 gap-5 px-5 py-10">
      <Link className="w-fit font-semibold underline" href="/">
        Zoralogic
      </Link>
      <h1 className="text-headline-lg">{kind === "terms" ? "Terms of use" : "Privacy notice"}</h1>
      <div className="rounded border border-border bg-panel p-5">
        <PolicyText document={doc} />
      </div>
      <PolicyLinks />
    </main>
  );
}
