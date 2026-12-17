import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "./alert-dialog";
import { Badge } from "./badge";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "./dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import { Input } from "./input";
import { Skeleton } from "./skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";

describe("Button", () => {
  it("defaults to type=button so it never submits a form by accident", () => {
    render(<Button>Compile</Button>);
    expect(screen.getByRole("button", { name: "Compile" })).toHaveAttribute("type", "button");
  });

  it.each(["default", "action", "destructive", "outline", "secondary", "ghost", "link"] as const)(
    "renders the %s variant",
    (variant) => {
      render(<Button variant={variant}>Run verification</Button>);
      expect(screen.getByRole("button")).toHaveAttribute("data-variant", variant);
    },
  );

  it("does not fire when disabled", async () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Run verification
      </Button>,
    );
    await userEvent.click(screen.getByRole("button"));
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe("Badge and Skeleton", () => {
  it("renders a semantic badge and a static skeleton", () => {
    render(
      <>
        <Badge variant="danger">FAULT INJECTED</Badge>
        <Skeleton data-testid="skeleton" />
      </>,
    );
    expect(screen.getByText("FAULT INJECTED")).toHaveAttribute("data-variant", "danger");
    // ISA-101 / design system: nothing pulses unless it represents live plant state.
    expect(screen.getByTestId("skeleton")).not.toHaveClass("animate-pulse");
  });
});

describe("Input", () => {
  it("exposes the invalid state to assistive technology", () => {
    render(<Input aria-label="Address" aria-invalid defaultValue="Q0.1" />);
    expect(screen.getByRole("textbox", { name: "Address" })).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });
});

describe("Dialog keyboard", () => {
  it("opens from the keyboard, traps focus and closes on Escape, returning focus", async () => {
    const user = userEvent.setup();
    render(
      <Dialog>
        <DialogTrigger asChild>
          <Button>Rename program</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogTitle>Rename program</DialogTitle>
          <DialogDescription>The name appears in run reports.</DialogDescription>
          <Input aria-label="Name" defaultValue="Settle and decant v3" />
        </DialogContent>
      </Dialog>,
    );
    const trigger = screen.getByRole("button", { name: "Rename program" });
    trigger.focus();
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog", { name: "Rename program" });
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await user.tab();
    await user.tab();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it("alert dialog focuses the safe choice first, never the destructive action", async () => {
    const user = userEvent.setup();
    render(
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="destructive">Stop run</Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogTitle>Stop this run?</AlertDialogTitle>
          <AlertDialogDescription>The run ends as cancelled.</AlertDialogDescription>
          <AlertDialogCancel>Keep running</AlertDialogCancel>
          <AlertDialogAction variant="destructive">Stop run</AlertDialogAction>
        </AlertDialogContent>
      </AlertDialog>,
    );
    await user.click(screen.getByRole("button", { name: "Stop run" }));
    await screen.findByRole("alertdialog");
    expect(screen.getByRole("button", { name: "Keep running" })).toHaveFocus();
  });
});

describe("Tabs keyboard", () => {
  it("moves between tabs with the arrow keys", async () => {
    const user = userEvent.setup();
    render(
      <Tabs defaultValue="st">
        <TabsList>
          <TabsTrigger value="st">Structured Text</TabsTrigger>
          <TabsTrigger value="ladder">Ladder</TabsTrigger>
        </TabsList>
        <TabsContent value="st">ST view</TabsContent>
        <TabsContent value="ladder">Ladder view</TabsContent>
      </Tabs>,
    );
    await user.click(screen.getByRole("tab", { name: "Structured Text" }));
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Ladder" })).toHaveFocus();
    expect(screen.getByRole("tab", { name: "Ladder" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Ladder view");
  });
});

describe("DropdownMenu keyboard", () => {
  it("opens with Enter, moves with arrows and selects with Enter", async () => {
    const user = userEvent.setup();
    const onRun = vi.fn();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>Program</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Open Structured Text</DropdownMenuItem>
          <DropdownMenuItem onSelect={onRun}>Run verification</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    screen.getByRole("button", { name: "Program" }).focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("menu");
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Run verification" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onRun).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
