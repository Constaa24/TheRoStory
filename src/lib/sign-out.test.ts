import { describe, expect, it, vi } from "vitest";
import { AuthError } from "@supabase/supabase-js";
import { endSession } from "./sign-out";

describe("endSession", () => {
  it("asks the server once when it answers", async () => {
    const signOut = vi.fn().mockResolvedValue({ error: null });
    await endSession({ signOut });
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledWith();
  });

  it("signs out of this device when the server fails", async () => {
    const signOut = vi.fn()
      .mockResolvedValueOnce({ error: new AuthError("unavailable", 503) })
      .mockResolvedValueOnce({ error: null });
    await endSession({ signOut });
    expect(signOut).toHaveBeenLastCalledWith({ scope: "local" });
  });

  it("signs out of this device when there is no connection", async () => {
    const signOut = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce({ error: null });
    await endSession({ signOut });
    expect(signOut).toHaveBeenLastCalledWith({ scope: "local" });
  });
});
