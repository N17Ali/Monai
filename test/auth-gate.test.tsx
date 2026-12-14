import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthGate, SessionControls } from "../app/src/features/auth/auth-gate";
import { ApiError } from "../shared/contracts/api";

const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/shared/api/client", () => ({ api }));
afterEach(cleanup);

describe("production browser auth gate", () => {
  it("does not mount private queries before a session is proven and removes the private tree on logout", async () => {
    let confirm: (value: { user: { id: string; username: string } }) => void = () => {};
    api.mockImplementation((path: string) => {
      if (path === "/api/auth/me") return new Promise((resolve) => { confirm = resolve; });
      if (path === "/api/auth/logout") return Promise.resolve({});
      throw new Error("unexpected request");
    });
    const renderPrivate = vi.fn();
    function PrivateApplication() {
      renderPrivate();
      return <><p>private data</p><SessionControls /></>;
    }

    render(<AuthGate><PrivateApplication /></AuthGate>);
    expect(await screen.findByRole("status", { name: "در حال بررسی نشست" })).toBeVisible();
    expect(renderPrivate).not.toHaveBeenCalled();
    confirm({ user: { id: "owner", username: "person" } });
    expect(await screen.findByText("private data")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "خروج از حساب person" }));
    await waitFor(() => expect(screen.queryByText("private data")).not.toBeInTheDocument());
    expect(await screen.findByRole("heading", { name: "ورود به حساب" })).toBeVisible();
  });

  it("shows sign-in for an anonymous response without mounting private content", async () => {
    api.mockRejectedValue(new ApiError(401, "anonymous"));
    render(<AuthGate><p>private data</p></AuthGate>);
    expect(await screen.findByRole("heading", { name: "ورود به حساب" })).toBeVisible();
    expect(screen.queryByText("private data")).not.toBeInTheDocument();
  });
});
