import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { AuthProvider, useAuth } from "../src/auth/AuthContext.js";

const apiMocks = vi.hoisted(() => ({
  getCurrentUser: vi.fn(async () => null),
  login: vi.fn(async () => ({ id: 1, email: "user@example.com", roles: [], permissions: [] })),
  logout: vi.fn(async () => undefined),
  fetchCsrfToken: vi.fn(async () => "csrf")
}));

vi.mock("../src/services/api.js", () => ({
  ...apiMocks,
  ApiError: class ApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
}));

function LoginProbe() {
  const { login, loading } = useAuth();
  return (
    <button type="button" onClick={() => { void login("user@example.com", "password"); void login("user@example.com", "password"); }}>
      {loading ? "loading" : "ready"}
    </button>
  );
}

describe("AuthContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiMocks.getCurrentUser.mockResolvedValue(null);
  });

  afterEach(() => {
    // allow deferred promise cleanup
  });

  it("calls getCurrentUser only once under StrictMode", async () => {
    render(
      <React.StrictMode>
        <AuthProvider>
          <div>child</div>
        </AuthProvider>
      </React.StrictMode>
    );
    await screen.findByText("child");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(apiMocks.getCurrentUser).toHaveBeenCalledTimes(1);
  });

  it("deduplicates concurrent login submissions", async () => {
    render(
      <AuthProvider>
        <LoginProbe />
      </AuthProvider>
    );
    const button = await screen.findByRole("button");
    button.click();
    await waitFor(() => expect(apiMocks.login).toHaveBeenCalledTimes(1));
  });
});
