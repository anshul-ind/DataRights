import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LoginForm } from "@/app/(public)/login/login-form";

const nav = vi.hoisted(() => ({
  replace: vi.fn(),
  refresh: vi.fn(),
  search: "",
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, refresh: nav.refresh }),
  useSearchParams: () => new URLSearchParams(nav.search),
}));

describe("Login form", () => {
  beforeEach(() => {
    nav.replace.mockReset();
    nav.refresh.mockReset();
    nav.search = "";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts credentials with cookies and redirects after login", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ user: { id: "u1" } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    render(<LoginForm />);

    await user.type(screen.getByLabelText(/email/i), "buyer@example.com");
    await user.type(screen.getByLabelText(/password/i), "password123");
    await user.click(screen.getByTestId("auth-submit"));

    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/contributor"));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, options] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/auth\/login$/);
    expect(options.credentials).toBe("include");
    expect(JSON.parse(String(options.body))).toEqual({
      email: "buyer@example.com",
      password: "password123",
    });
    expect(nav.refresh).toHaveBeenCalled();
  });

  it("switches to registration", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({}),
    });
    vi.stubGlobal("fetch", fetchMock);

    const user = userEvent.setup();
    render(<LoginForm />);

    await user.click(screen.getByRole("button", { name: "Create account" }));
    await user.type(screen.getByLabelText(/email/i), "new@example.com");
    await user.type(screen.getByLabelText(/password/i), "password123");
    await user.click(screen.getByTestId("auth-submit"));

    await waitFor(() =>
      expect(fetchMock.mock.calls[0]?.[0]).toMatch(/\/auth\/register$/),
    );
  });

  it("shows the API error message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({
          error: { code: "invalid_credentials", message: "Invalid email or password" },
        }),
      }),
    );

    const user = userEvent.setup();
    render(<LoginForm />);

    await user.type(screen.getByLabelText(/email/i), "wrong@example.com");
    await user.type(screen.getByLabelText(/password/i), "password123");
    await user.click(screen.getByTestId("auth-submit"));

    expect(
      await screen.findByText("Invalid email or password"),
    ).toBeInTheDocument();
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it("restores an expired session from the refresh cookie", async () => {
    nav.search = "next=%2Fupload";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({}),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<LoginForm />);

    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/upload"));
    expect(fetchMock.mock.calls[0]?.[0]).toMatch(/\/auth\/refresh$/);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      method: "POST",
      credentials: "include",
    });
  });
});
