import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";

import { ApiStatus } from "./api-status";
import { AppShell } from "./app-shell";
import { StatusBar, StatusBarButton, StatusBarItem } from "./status-bar";

vi.mock("next/navigation", () => ({
  usePathname: () => "/plants",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={client}>
      <TooltipProvider>{children}</TooltipProvider>
    </QueryClientProvider>
  );
}

function mockFetch(impl: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(impl));
}

/** /health answers; /v1/me says nobody is signed in. */
function mockSignedOutApi() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Request) =>
      new URL(input.url).pathname.endsWith("/v1/me")
        ? Response.json(
            {
              error: {
                code: "unauthorized",
                message: "Sign in to continue.",
                retryable: false,
                request_id: "r",
              },
            },
            { status: 401 },
          )
        : Response.json({ status: "ok", version: "0.1.0" }),
    ),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ApiStatus", () => {
  it("shows connected with the API version once /health answers", async () => {
    mockFetch(async () => Response.json({ status: "ok", version: "0.1.0" }));
    render(wrap(<ApiStatus />));
    expect(screen.getByRole("status")).toHaveTextContent("API connecting");
    expect(await screen.findByText("API connected")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveAttribute("title", "API 0.1.0");
  });

  it("shows offline when the API cannot be reached", async () => {
    mockFetch(async () => {
      throw new TypeError("Failed to fetch");
    });
    render(wrap(<ApiStatus />));
    expect(await screen.findByText("API offline")).toBeInTheDocument();
  });

  it("shows unavailable when the API answers with an error", async () => {
    mockFetch(async () =>
      Response.json(
        {
          error: {
            code: "service_unavailable",
            message: "Starting up.",
            retryable: true,
            request_id: "abc12345",
            details: null,
          },
        },
        { status: 503 },
      ),
    );
    render(wrap(<ApiStatus />));
    expect(await screen.findByText("API unavailable")).toBeInTheDocument();
  });
});

describe("AppShell", () => {
  it("has a skip link to the main region and a labelled primary navigation", async () => {
    mockSignedOutApi();
    render(wrap(<AppShell>content</AppShell>));
    const skip = screen.getByRole("link", { name: "Skip to main content" });
    expect(skip).toHaveAttribute("href", "#main-content");
    expect(screen.getByRole("main")).toHaveAttribute("id", "main-content");
    expect(screen.getByRole("navigation", { name: "Primary" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Plants" })).toHaveAttribute("aria-current", "page");
    // Signed out: only public sections are offered.
    expect(await screen.findByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/sign-in",
    );
    expect(screen.queryByRole("link", { name: "Projects" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Playground" })).not.toBeInTheDocument();
  });
});

describe("AppShell status bar slot", () => {
  it("renders the status bar below the main region, as the contentinfo landmark", () => {
    mockSignedOutApi();
    render(
      wrap(
        <AppShell statusBar={<StatusBar start={<StatusBarItem>Online</StatusBarItem>} />}>
          content
        </AppShell>,
      ),
    );
    const bar = screen.getByRole("contentinfo", { name: "Status" });
    expect(screen.getByRole("main")).not.toContainElement(bar);
  });
});

describe("StatusBar", () => {
  it("is a labelled footer whose items carry a tone and whose details open on click", () => {
    const onClick = vi.fn();
    render(
      <StatusBar
        start={<StatusBarItem tone="danger">Offline</StatusBarItem>}
        end={<StatusBarButton onClick={onClick}>strucpp 1.0.0</StatusBarButton>}
      />,
    );
    expect(screen.getByRole("contentinfo", { name: "Status" })).toBeInTheDocument();
    expect(screen.getByText("Offline")).toHaveAttribute("data-tone", "danger");
    screen.getByRole("button", { name: "strucpp 1.0.0" }).click();
    expect(onClick).toHaveBeenCalledOnce();
  });
});
