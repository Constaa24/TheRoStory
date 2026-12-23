// The page around an email's HTML. Without it a screen reader doesn't know
// which language to read in, layout tables or not, and some spam filters
// count a missing doctype against the letter.

export const escapeHtml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** Which language a piece of a mixed letter is in: Romanian has letters English doesn't. */
export const languageOf = (text: string): "en" | "ro" => (/[ăâîșțşţ]/i.test(text) ? "ro" : "en");

/** `body` is HTML already; the title is plain text. */
export const emailPage = (page: { lang: "en" | "ro"; title: string; background?: string; body: string }): string =>
  `<!DOCTYPE html>
<html lang="${page.lang}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(page.title)}</title>
</head>
<body style="margin:0;padding:0;background-color:${page.background ?? "#ffffff"};">
${page.body}
</body>
</html>`;
