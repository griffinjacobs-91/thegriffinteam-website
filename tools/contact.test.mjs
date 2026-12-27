// The contact form's function, with Resend faked. Sends nothing.
// Run: node --test tools/contact.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "../netlify/functions/contact.mjs";

const ENV = { RESEND_API_KEY: "re_test", LEAD_FROM: "Website <forms@example.com>", LEAD_TO: "owner@example.com" };
const GOOD = { name: "Pat Lee", email: "pat@example.org", phone: "970 555 0101", interest: "Selling", message: "Hi\nthere <b>" };
const req = (body, headers = {}) => new Request("https://site.example/api/contact", { method: "POST", headers: { origin: "https://site.example", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
function resend(status = 200) {
  const calls = [];
  return { calls, send: async (url, o) => (calls.push({ url, body: JSON.parse(o.body) }), new Response("{}", { status })) };
}

test("a good message goes to the owner once, and a reply goes to the visitor", async () => {
  const r = resend();
  const res = await handle(req(GOOD), ENV, r.send);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true });
  assert.equal(r.calls.length, 1);
  const { body } = r.calls[0];
  assert.deepEqual([body.from, body.to, body.reply_to], [ENV.LEAD_FROM, [ENV.LEAD_TO], GOOD.email]);
  assert.match(body.text, /Hi\nthere <b>/);
  assert.match(body.html, /there &lt;b&gt;/);
  assert.doesNotMatch(body.html, /there <b>/);
});

test("not set up, refused or unreachable: never a false success, so the page can use FormSubmit", async () => {
  for (const missing of Object.keys(ENV)) assert.equal((await handle(req(GOOD), { ...ENV, [missing]: "" }, resend().send)).status, 503);
  assert.equal((await handle(req(GOOD), ENV, resend(429).send)).status, 502);
  assert.equal((await handle(req(GOOD), ENV, async () => { throw new Error("down"); })).status, 502);
});

test("another site, a bot, and a bad form send nothing", async () => {
  const r = resend();
  assert.equal((await handle(req(GOOD, { origin: "https://other.example" }), ENV, r.send)).status, 403);
  assert.equal((await handle(req({ ...GOOD, _honey: "x" }), ENV, r.send)).status, 200);
  assert.equal((await handle(req({ ...GOOD, email: "nope" }), ENV, r.send)).status, 400);
  assert.equal((await handle(req({ ...GOOD, email: "a@b.co, c@d.co" }), ENV, r.send)).status, 400);
  assert.equal((await handle(req("not json"), ENV, r.send)).status, 400);
  assert.equal((await handle(req({ ...GOOD, message: "x".repeat(30000) }), ENV, r.send)).status, 413);
  assert.equal(r.calls.length, 0);
});

test("a line break in the name cannot reach the subject", async () => {
  const r = resend();
  await handle(req({ ...GOOD, name: "Pat\r\nBcc: x@example.com" }), ENV, r.send);
  assert.equal(r.calls[0].body.subject, "New message from your website: Pat Bcc: x@example.com");
});
