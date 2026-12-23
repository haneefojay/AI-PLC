import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { stLineId, StListing } from "./st-listing";

describe("StListing", () => {
  it("lists every line, blank ones included, with a number that is not read or selected", () => {
    render(<StListing source={"PROGRAM a\n\n  x := TRUE;\nEND_PROGRAM\n"} label="Program" ids />);
    const lines = within(screen.getByRole("list", { name: "Program" })).getAllByRole("listitem");
    expect(lines).toHaveLength(4);
    expect(lines[2]).toHaveTextContent("x := TRUE;");
    expect(lines[2]).toHaveAttribute("id", stLineId(3));
    expect(within(lines[2]).getByText("3")).toHaveAttribute("aria-hidden", "true");
  });

  it("leaves the ids out of a second copy", () => {
    const { container } = render(<StListing source="x := 1;" label="Program for print" />);
    expect(container.querySelector("[id]")).toBeNull();
  });
});
