import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.121.0";
import { getCorsHeaders, isAllowedOrigin } from "../_shared/cors.ts";
import { createRateLimiter, getClientIp } from "../_shared/rate-limit.ts";
import { jsonResponse as json } from "../_shared/http.ts";
import { isWaiting, tokenToSend } from "../_shared/newsletter-request.ts";
import { emailPage } from "../_shared/email-page.ts";

// Per-IP rate limiter (shared implementation in _shared/rate-limit.ts).
const rateLimiter = createRateLimiter({
  globalKey: "__rostoryNewsletterRateLimit",
  windowMs: 10 * 60 * 1000, // 10 minutes
  max: 5,
});
const isRateLimited = (req: Request): boolean =>
  rateLimiter.isRateLimited(`ip:${getClientIp(req)}`);

// Minimum gap between confirmation emails to the same pending address.
// Independent of the per-IP limit: bounds confirmation-email volume per
// target inbox even across rotating IPs.
const RESEND_COOLDOWN_MS = 2 * 60 * 1000; // 2 minutes

// A day's ceiling per address, on top of the cooldown: two minutes apart is
// still 700 letters a day to one inbox. (In memory, so per warm instance.)
const dailyPerAddress = createRateLimiter({
  globalKey: "__rostoryNewsletterPerAddress",
  windowMs: 24 * 60 * 60 * 1000,
  max: 4,
});

const SITE_URL = "https://therostory.com";

const confirmEmailText = (confirmUrl: string, lang: "en" | "ro") =>
  lang === "ro"
    ? `Confirmă-ți abonarea la buletinul The RoStory (o scrisoare pe lună, de pe drum):\n\n${confirmUrl}\n\nDacă nu tu ai cerut acest email, îl poți ignora liniștit — nu vei primi nimic fără confirmare.\n`
    : `Confirm your subscription to The RoStory dispatch (one letter a month, from the road):\n\n${confirmUrl}\n\nIf you didn't request this, you can safely ignore this email — nothing is sent without confirmation.\n`;

const confirmEmailHtml = (confirmUrl: string, lang: "en" | "ro") => {
  const copy = lang === "ro"
    ? {
        title: "Confirmă-ți abonarea",
        body: "Apasă butonul de mai jos pentru a confirma abonarea la buletinul The RoStory — o scrisoare pe lună, de pe drum.",
        button: "Confirmă abonarea",
        ignore: "Dacă nu tu ai cerut acest email, îl poți ignora liniștit — nu vei primi nimic fără confirmare.",
      }
    : {
        title: "Confirm your subscription",
        body: "Click the button below to confirm your subscription to The RoStory dispatch — one letter a month, from the road.",
        button: "Confirm subscription",
        ignore: "If you didn't request this, you can safely ignore this email — nothing is sent without confirmation.",
      };
  return emailPage({ lang, title: copy.title, body: `
    <div style="font-family: Georgia, serif; max-width: 520px; margin: 0 auto; padding: 32px 24px; color: #222;">
      <p style="font-style: italic; font-size: 26px; margin: 0 0 16px;">The RoStory</p>
      <h1 style="font-size: 20px; margin: 0 0 12px;">${copy.title}</h1>
      <p style="line-height: 1.6; margin: 0 0 24px;">${copy.body}</p>
      <p style="margin: 0 0 28px;">
        <a href="${confirmUrl}"
           style="display: inline-block; background: #c9a96e; color: #1a1611; text-decoration: none; padding: 12px 28px; border-radius: 999px; font-weight: bold;">
          ${copy.button}
        </a>
      </p>
      <p style="font-size: 13px; color: #666; line-height: 1.5;">${copy.ignore}</p>
    </div>` });
};

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { ok: false, error: "Method not allowed" }, corsHeaders);

  try {
    const origin = req.headers.get("Origin");
    if (origin && !isAllowedOrigin(origin)) {
      return json(403, { ok: false, error: "Origin not allowed" }, corsHeaders);
    }
    if (isRateLimited(req)) {
      return json(429, { ok: false, error: "Too many requests. Please try again later." }, corsHeaders, { "Retry-After": "600" });
    }

    // A body that isn't JSON is the caller's mistake: 400, not "Server error".
    const parsed = await req.json().catch(() => null);
    if (!parsed || typeof parsed !== "object") {
      return json(400, { ok: false, error: "Invalid request" }, corsHeaders);
    }
    const { email, website, language } = parsed as Record<string, unknown>;

    // Honeypot — real users never fill this hidden field. The answer is the
    // usual one, so a bot isn't told which field gave it away.
    if (String(website || "").trim()) {
      return json(200, { ok: true }, corsHeaders);
    }

    const safeEmail = String(email || "").trim().toLowerCase();
    const lang: "en" | "ro" = language === "ro" ? "ro" : "en";
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!safeEmail || safeEmail.length > 254 || !emailRegex.test(safeEmail)) {
      return json(400, { ok: false, error: "Invalid email" }, corsHeaders);
    }

    const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
    const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
    const FROM = Deno.env.get("NEWSLETTER_FROM_EMAIL") || Deno.env.get("CONTACT_FROM_EMAIL");
    if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !RESEND_API_KEY || !FROM) {
      return json(500, { ok: false, error: "Server not configured" }, corsHeaders);
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    // Opportunistic hygiene: drop never-confirmed rows whose token expired
    // long ago (the confirm TTL is 7 days; we keep a generous 30-day buffer).
    // Runs on subscribe so the table stays tidy without a separate cron job.
    // Best-effort — a failure here must not block a real subscription.
    {
      const staleCutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      const { error: cleanupError } = await admin
        .from("newsletter_subscribers")
        .delete()
        .eq("status", "pending")
        .lt("confirm_sent_at", staleCutoff);
      if (cleanupError) console.warn("newsletter-subscribe stale cleanup failed:", cleanupError.message);
    }

    const { data: existing, error: lookupError } = await admin
      .from("newsletter_subscribers")
      .select("id, status, confirm_sent_at, confirm_token, unsubscribed_at")
      .eq("email", safeEmail)
      .maybeSingle();
    if (lookupError) throw lookupError;

    // Already confirmed → say nothing distinctive. A generic OK means this
    // endpoint can't be used to probe who is subscribed.
    if (existing?.status === "confirmed") {
      return json(200, { ok: true }, corsHeaders);
    }

    // Waiting, with a confirmation sent very recently → don't re-send. Stops
    // this endpoint from being used to bomb an arbitrary address with
    // confirmation emails (double opt-in abuse), and stops a user spamming
    // their own inbox. The earlier link stays valid; we just return a
    // generic OK without issuing a new email.
    if (
      existing &&
      isWaiting(existing) &&
      existing.confirm_sent_at &&
      Date.now() - new Date(existing.confirm_sent_at).getTime() < RESEND_COOLDOWN_MS
    ) {
      return json(200, { ok: true }, corsHeaders);
    }

    // Past the day's ceiling: the same quiet answer as the cooldown's.
    if (dailyPerAddress.isRateLimited(`email:${safeEmail}`)) {
      return json(200, { ok: true }, corsHeaders);
    }

    // New, still waiting, or previously unsubscribed: (re)send the
    // confirmation email. upsert on the unique `email` is atomic at the DB
    // level, so two concurrent first-time requests for the same address can't
    // collide on the unique constraint (the previous lookup-then-insert raced
    // and surfaced a 500 to the loser).
    const confirmToken = tokenToSend(existing);
    const { error: upsertError } = await admin
      .from("newsletter_subscribers")
      .upsert(
        {
          email: safeEmail,
          // Someone who unsubscribed stays so until they open the new link:
          // newsletter-confirm clears it (see newsletter-request.ts).
          status: existing?.status === "unsubscribed" ? "unsubscribed" : "pending",
          confirm_token: confirmToken,
          confirm_sent_at: new Date().toISOString(),
        },
        { onConflict: "email" }
      );
    if (upsertError) throw upsertError;

    // Locale-prefixed: the email body is already written in the subscriber's
    // language (see confirmEmailHtml), so sending them to the English
    // confirmation page was the one step of the flow that switched languages
    // under them. English keeps the bare path — see src/lib/locale.ts.
    const confirmPath = lang === "ro" ? "/ro/newsletter/confirm" : "/newsletter/confirm";
    const confirmUrl = `${SITE_URL}${confirmPath}?token=${confirmToken}`;
    // The row was marked "sent" before the email was: if the email is
    // refused, put the row back as it was, so the cooldown doesn't lock the
    // reader out of trying again and a returning subscriber's record isn't
    // left half changed.
    const rollback = async () => {
      const { error } = existing
        ? await admin
            .from("newsletter_subscribers")
            .update({
              status: existing.status,
              confirm_token: existing.confirm_token ?? null,
              confirm_sent_at: existing.confirm_sent_at ?? null,
            })
            .eq("email", safeEmail)
        : await admin.from("newsletter_subscribers").delete().eq("email", safeEmail);
      if (error) console.warn("newsletter-subscribe rollback failed:", error.message);
    };

    let resendResp: Response;
    try {
      resendResp = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: FROM,
          to: [safeEmail],
          subject: lang === "ro"
            ? "Confirmă-ți abonarea — The RoStory"
            : "Confirm your subscription — The RoStory",
          html: confirmEmailHtml(confirmUrl, lang),
          text: confirmEmailText(confirmUrl, lang),
        }),
      });
    } catch (error) {
      console.error("newsletter-subscribe Resend unreachable:", error instanceof Error ? error.message : String(error));
      await rollback();
      return json(500, { ok: false, error: "Failed to send confirmation. Please try again later." }, corsHeaders);
    }

    if (!resendResp.ok) {
      console.error("newsletter-subscribe Resend error:", resendResp.status, await resendResp.text());
      await rollback();
      return json(500, { ok: false, error: "Failed to send confirmation. Please try again later." }, corsHeaders);
    }

    return json(200, { ok: true }, corsHeaders);
  } catch (error) {
    console.error("newsletter-subscribe error:", error instanceof Error ? error.message : String(error));
    return json(500, { ok: false, error: "Server error" }, corsHeaders);
  }
});
