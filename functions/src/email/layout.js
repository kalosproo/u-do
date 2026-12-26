/**
 * The one look every U.Do email shares: a moving picture, a title, the point,
 * and a button.
 *
 * Tables and inline styles because mail apps ignore most of CSS, and a GIF for
 * the movement because none of them run code. The picture's first frame is the
 * finished drawing, which is all Outlook on Windows shows.
 */

export const APP_URL = "https://u-do-sigma.vercel.app";

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const ART = {
  confirm: "An envelope opens and the card inside is ticked.",
  reset: "Password dots fill in and a padlock opens and closes.",
  morning: "The sun rises over hills as three tasks are ticked off.",
  month: "A month of days fills in, then a row of bars rises.",
  welcome: "The sun comes up over the hills and U.Do's logo draws itself inside, bar by bar.",
  deleted: "The sun sets behind the hills and a few stars come out.",
  pro: "An infinity sign draws itself in the sun and a ring of light opens.",
  receipt: "A receipt slides up, its lines appear and a tick draws itself.",
  failed: "A bank card goes into a slot, slips back a little and a small exclamation mark appears.",
  ended: "A big switch slides from on to off and the sun's glow softens.",
};

export const escape = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** One table row of text. `html` is already escaped by whoever wrote it. */
export const row = (html, style = "") =>
  `<tr><td style="font-family:${FONT};font-size:16px;line-height:1.6;color:#bababa;${style}">${html}</td></tr>`;

/** Label over value, one pair a line. */
export const factRows = (facts) => facts.map(([label, value], i) => row(
  `<div style="font-size:14px;color:#8f8f8f">${escape(label)}</div><div style="font-size:22px;line-height:1.35;font-weight:600;letter-spacing:-.02em;color:#f4f4f4">${escape(value)}</div>`,
  i ? "padding:14px 0;border-top:1px solid #262626;" : "padding:28px 0 14px;"
)).join("\n");

/**
 * `body` is ready-made table rows; everything else is plain text and escaped
 * here. `preview` is the grey line an inbox shows after the subject.
 */
export const layout = ({ art, preview, title, intro, body = "", button, footer }) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${escape(title)}</title></head>
<body style="margin:0;padding:0;background:#000">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escape(preview)}${"&#847;&zwnj;&nbsp;".repeat(60)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#000000" style="background:#000"><tr><td align="center" style="padding:24px 16px 40px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;text-align:left">
<tr><td bgcolor="#0e0e0e" style="background:#0e0e0e;border-radius:22px;overflow:hidden"><img src="${APP_URL}/email/${art}.gif" width="520" alt="${ART[art]}" style="display:block;width:100%;height:auto;border:0;border-radius:22px;color:#a0a0a0;font:14px/1.5 ${FONT}"></td></tr>
<tr><td style="padding:32px 8px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${row(escape(title), "font-size:30px;line-height:1.15;font-weight:700;letter-spacing:-.03em;color:#f4f4f4;")}
${row(escape(intro), "padding-top:12px;")}
${body}
${button ? `<tr><td style="padding-top:28px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td bgcolor="#f4f4f4" style="background:#f4f4f4;border-radius:999px;mso-padding-alt:16px 30px"><a href="${escape(button.url)}" style="display:inline-block;padding:16px 30px;font:600 16px/1 ${FONT};color:#000;text-decoration:none;border-radius:999px">${escape(button.label)}</a></td></tr></table></td></tr>` : ""}
${row(footer, "padding-top:36px;font-size:13px;color:#8f8f8f;")}
</table></td></tr></table>
</td></tr></table></body></html>`;

/** A whole email, both versions, from plain words. `more` is one link after the footer. */
export const message = ({ art, subject, title, intro, facts = [], button, footer, more }) => ({
  subject,
  text: [
    title, "", intro, "",
    ...(facts.length ? [...facts.map(([label, value]) => `${label}: ${value}`), ""] : []),
    ...(button ? [`${button.label}: ${button.url}`, ""] : []),
    footer, `${more.label}: ${more.url}`,
  ].join("\n"),
  html: layout({
    art, preview: intro, title, intro, button,
    body: factRows(facts),
    footer: `${escape(footer)} <a href="${escape(more.url)}" style="color:#bababa">${escape(more.label)}</a>`,
  }),
});
