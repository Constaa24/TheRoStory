import { beforeEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { canUseOwnAddress, captureGoogleAnswer, prepareGoogleSignIn, takeGoogleAnswer } from "./google-sign-in";

const CALLBACK = "https://therostory.com/ro/auth/callback";
const arrive = (path: string) => { window.history.replaceState(null, "", path); captureGoogleAnswer(); };
const ask = async () => new URL(await prepareGoogleSignIn(CALLBACK, "ro")).searchParams;

describe("google sign-in", () => {
  beforeEach(() => {
    sessionStorage.clear();
    takeGoogleAnswer();
    window.history.replaceState(null, "", "/");
  });

  it("is used only on the address registered with Google", () => {
    expect(canUseOwnAddress("https://therostory.com")).toBe(true);
    for (const other of ["http://therostory.com", "https://www.therostory.com", "https://therostory.com.example.com", "http://localhost:3000"]) {
      expect(canUseOwnAddress(other)).toBe(false);
    }
  });

  it("asks Google for an ID token on our own callback, with the nonce hashed", async () => {
    const q = await ask();
    expect(q.get("redirect_uri")).toBe(CALLBACK);
    expect(q.get("response_type")).toBe("id_token");
    expect(q.get("scope")).toBe("openid email profile");
    arrive(`/ro/auth/callback#state=${q.get("state")}&id_token=abc`);
    const answer = takeGoogleAnswer();
    if (!answer?.ok) throw new Error("expected a token");
    expect(answer.token).toBe("abc");
    expect(createHash("sha256").update(answer.nonce).digest("hex")).toBe(q.get("nonce"));
  });

  it("takes the token out of the address and gives it once", async () => {
    const q = await ask();
    arrive(`/auth/callback#id_token=abc&state=${q.get("state")}`);
    expect(window.location.hash).toBe("");
    expect(takeGoogleAnswer()?.ok).toBe(true);
    expect(takeGoogleAnswer()).toBeNull();
  });

  it("refuses an answer this tab didn't ask for, and one used twice", async () => {
    arrive("/auth/callback#id_token=abc&state=made-up");
    expect(takeGoogleAnswer()).toEqual({ ok: false, reason: "unexpected" });
    const state = (await ask()).get("state");
    arrive("/auth/callback#id_token=abc");
    expect(takeGoogleAnswer()).toEqual({ ok: false, reason: "unexpected" });
    arrive(`/auth/callback#id_token=abc&state=${state}`);
    expect(takeGoogleAnswer()).toEqual({ ok: false, reason: "unexpected" });
  });

  it("knows a cancelled sign-in", async () => {
    const q = await ask();
    arrive(`/auth/callback#error=access_denied&state=${q.get("state")}`);
    expect(takeGoogleAnswer()).toEqual({ ok: false, reason: "denied" });
  });

  it("leaves other addresses alone", () => {
    for (const path of ["/auth/callback?code=x", "/auth/callback#error=access_denied&error_code=otp_expired", "/map#id_token=abc"]) {
      arrive(path);
      expect(window.location.pathname + window.location.search + window.location.hash).toBe(path);
      expect(takeGoogleAnswer()).toBeNull();
    }
  });
});
