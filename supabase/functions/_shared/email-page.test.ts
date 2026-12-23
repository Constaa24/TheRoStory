// npm run test:edge
import { emailPage, escapeHtml, languageOf } from "./email-page.ts";

const assert = (ok: boolean, what: string) => { if (!ok) throw new Error(what); };

Deno.test("an email is a whole page that names its language and title", () => {
  const html = emailPage({ lang: "ro", title: `Buletinul "de iarnă" <1>`, body: "<p>Salut</p>" });
  assert(html.startsWith("<!DOCTYPE html>"), "no doctype");
  assert(html.includes('<html lang="ro">'), "no language");
  assert(html.includes("<title>Buletinul &quot;de iarnă&quot; &lt;1&gt;</title>"), "title missing or not escaped");
  assert(html.includes("<p>Salut</p>"), "body changed");
});

Deno.test("what a reader typed can't become markup", () => {
  assert(escapeHtml(`<img src=x onerror='a("b")'>&`) === "&lt;img src=x onerror=&#39;a(&quot;b&quot;)&#39;&gt;&amp;", "not escaped");
});

Deno.test("a Romanian paragraph is told from an English one", () => {
  assert(languageOf("Dragă cititorule, iată poveștile lunii.") === "ro", "Romanian missed");
  assert(languageOf("Dear reader, here are the stories of the month.") === "en", "English missed");
});
