import { describe, expect, it } from "vitest";

import { ApiError } from "@/lib/api/errors";

import { fieldErrors, formError } from "./field-errors";

function validation(details: Record<string, unknown>[]) {
  return new ApiError({
    code: "validation_error",
    message: "The request is not valid.",
    status: 422,
    retryable: false,
    requestId: "r",
    details,
  });
}

describe("fieldErrors", () => {
  it("maps each detail to its field by the last location element, first message wins", () => {
    const error = validation([
      { location: ["body", "password"], message: "This password is too common." },
      { location: ["body", "password"], message: "Too short." },
      { location: ["body", "email"], message: "Enter a valid email address." },
    ]);
    expect(fieldErrors(error)).toEqual({
      password: "This password is too common.",
      email: "Enter a valid email address.",
    });
  });

  it("ignores other errors and malformed details", () => {
    expect(fieldErrors(new Error("x"))).toEqual({});
    expect(fieldErrors(validation([{ location: "body", message: 1 }]))).toEqual({});
  });
});

describe("formError", () => {
  it("is empty when the field errors belong to the form's fields", () => {
    const error = validation([{ location: ["body", "email"], message: "Bad." }]);
    expect(formError(error, ["email", "password"])).toBeNull();
  });

  it("keeps an error the form has no field for", () => {
    const error = validation([{ location: ["body", "token"], message: "Bad." }]);
    expect(formError(error, ["email"])).toBe(error);
    expect(formError(null, ["email"])).toBeNull();
  });
});
