import { useQueryClient } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { shouldRetry } from "@/lib/api/query";

import { QueryProvider } from "./query-provider";

function RetryPolicy() {
  const retry = useQueryClient().getDefaultOptions().queries?.retry;
  return <p>{retry === shouldRetry ? "shared retry policy" : "default retry policy"}</p>;
}

describe("QueryProvider", () => {
  it("provides a client configured with the shared retry policy", () => {
    render(
      <QueryProvider>
        <RetryPolicy />
      </QueryProvider>,
    );
    expect(screen.getByText("shared retry policy")).toBeInTheDocument();
  });
});
