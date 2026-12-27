// The contact form's email to Kelley, sent through Resend (resend.com).
//
//   POST /api/contact   JSON, the form's own fields
//
// Set in Netlify, Project configuration, Environment variables:
//   RESEND_API_KEY   a sending-only key
//   LEAD_FROM        who it comes from, on a domain verified at Resend
//   LEAD_TO          who gets it
// Until all three are set it answers 503, and the page sends the message by
// FormSubmit as it always has (site/griffin.js). The page does the same when
// Resend refuses the message, so no message depends on this file alone.
//
// Nothing is stored and nothing is logged but the failure's status. The
// visitor never gets an email. Reply goes to the visitor.

const MAX_BODY = 20_000;

const line = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const answer = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

function sameSite(req) {
  const origin = req.headers.get("origin");
  return !!origin && URL.canParse(origin) && new URL(origin).host === new URL(req.url).host;
}

export function leadEmail(m) {
  const rows = [["Name", m.name], ["Email", m.email], ["Phone", m.phone || "not given"], ["Interested in", m.interest || "not given"]];
  const words = m.message || "(no message)";
  return {
    subject: `New message from your website: ${m.name}`,
    text: `${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${words}\n\nReply to this email to answer them.`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#1a1a1a;max-width:600px">${rows.map(([k, v]) => `<p style="margin:0 0 6px"><strong>${k}:</strong> ${esc(v)}</p>`).join("")}<p style="margin:18px 0;white-space:pre-wrap">${esc(words)}</p><p style="margin:0;color:#555555;font-size:14px">Reply to this email to answer them.</p></div>`,
  };
}

export async function handle(req, env, send = fetch) {
  if (req.method !== "POST") return answer(405, { success: false, error: "method" });
  if (!sameSite(req)) return answer(403, { success: false, error: "origin" });
  const { RESEND_API_KEY: key, LEAD_FROM: from, LEAD_TO: to } = env;
  if (!key || !from || !to) return answer(503, { success: false, error: "not set up" });

  const raw = await req.text();
  if (raw.length > MAX_BODY) return answer(413, { success: false, error: "too long" });
  let f;
  try { f = JSON.parse(raw); } catch { f = null; }
  if (!f || typeof f !== "object") return answer(400, { success: false, error: "unreadable" });
  if (line(f._honey, 10)) return answer(200, { success: true }); // a field people never see; only a bot fills it in

  const m = { name: line(f.name, 120), email: line(f.email, 200), phone: line(f.phone, 40), interest: line(f.interest, 60), message: String(f.message ?? "").trim().slice(0, 5000) };
  if (!m.name || !/^[^\s@<>,;:"\\]+@[^\s@<>,;:"\\]+\.[^\s@<>,;:"\\]+$/.test(m.email)) return answer(400, { success: false, error: "name and email" });

  try {
    const r = await send("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ from, to: [to], reply_to: m.email, ...leadEmail(m) }),
      signal: AbortSignal.timeout(8000),
    });
    if (r.ok) return answer(200, { success: true });
    console.error("contact: Resend refused the message:", r.status);
  } catch (e) {
    console.error("contact: Resend could not be reached:", e?.name);
  }
  return answer(502, { success: false, error: "not sent" });
}

export default (req) => handle(req, process.env);

// Over the limit it answers 429, and the page falls back to FormSubmit.
export const config = { path: "/api/contact", rateLimit: { windowLimit: 5, windowSize: 60, aggregateBy: ["ip", "domain"] } };
