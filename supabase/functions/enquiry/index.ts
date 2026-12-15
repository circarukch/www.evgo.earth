// Supabase Edge Function "enquiry": receives the website enquiry form, saves it
// to public.enquiries and emails it to EVGO via Gmail SMTP.
// Secrets (Edge Functions > Secrets): GMAIL_USER, GMAIL_APP_PASSWORD, ENQUIRY_TO.
// Deploy with "Verify JWT" OFF: the website calls it with the publishable key.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import nodemailer from "npm:nodemailer@6.9.16";

const DIVISIONS: Record<string, string> = {
  mobility: "Mobility", energy: "Energy", hospitality: "Hospitality", manufacturing: "Manufacturing",
  cares: "EVGO Cares (CSR idea)", hire: "Hire (buses and trucks)",
};
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed." }, 405);

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ ok: false, error: "Invalid request." }, 400); }

  // Honeypot: bots fill the hidden "website" field. Pretend success.
  if (str(b.website, 200)) return json({ ok: true });

  const division = str(b.division, 20);
  const name = str(b.name, 80), email = str(b.email, 120).toLowerCase(), phone = str(b.phone, 20);
  if (!DIVISIONS[division]) return json({ ok: false, error: "Please choose a division." }, 400);
  if (name.length < 2) return json({ ok: false, error: "Please enter your full name." }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ ok: false, error: "Please enter a valid email address." }, 400);
  if (!/^\+\d{7,15}$/.test(phone)) return json({ ok: false, error: "Please enter a valid mobile number." }, 400);
  const details = (Array.isArray(b.details) ? b.details : []).slice(0, 20)
    .filter((d) => Array.isArray(d) && d.length === 2)
    .map((d) => [str(d[0], 80), str(d[1], 300)]).filter((d) => d[0] && d[1]);
  const row = {
    division, topic: str(b.topic, 120), full_name: name, email, phone,
    company: str(b.company, 100), message: str(b.message, 2000), details,
    page: str(b.page, 200),
    ip: (req.headers.get("x-forwarded-for") || "").split(",")[0].trim().slice(0, 64),
    user_agent: (req.headers.get("user-agent") || "").slice(0, 300),
  };

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  // Simple abuse limit: 5 enquiries per hour from one IP or one email.
  const since = new Date(Date.now() - 3600_000).toISOString();
  const [byIp, byEmail] = await Promise.all([
    row.ip ? db.from("enquiries").select("id", { count: "exact", head: true }).eq("ip", row.ip).gte("created_at", since) : Promise.resolve({ count: 0 }),
    db.from("enquiries").select("id", { count: "exact", head: true }).eq("email", email).gte("created_at", since),
  ]);
  if ((byIp.count ?? 0) >= 5 || (byEmail.count ?? 0) >= 5) {
    return json({ ok: false, error: "Too many enquiries in a short time. Please try again later." }, 429);
  }

  const ins = await db.from("enquiries").insert(row).select("id").single();
  if (ins.error) { console.error(ins.error); return json({ ok: false, error: "Could not save the enquiry." }, 500); }

  const div = DIVISIONS[division];
  const subject = `${division === "cares" ? "EVGO Cares idea" : "EVGO enquiry: " + div}${row.topic ? " | " + row.topic : ""} | ${name}`;
  const lines: [string, string][] = [
    ["Division", div], ...(row.topic ? [[division === "cares" ? "Idea" : "Enquiry", row.topic] as [string, string]] : []),
    ...(details as [string, string][]),
    ["Name", name], ["Email", email], ["Mobile", phone],
    ...(row.company ? [["Company", row.company] as [string, string]] : []),
    ...(row.message ? [["Message", row.message] as [string, string]] : []),
  ];
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0f172a">
<h2 style="color:#0b1f4d;margin:0 0 12px">New ${division === "cares" ? "EVGO Cares idea" : esc(div) + " enquiry"} from www.evgo.earth</h2>
<table cellpadding="8" style="border-collapse:collapse;max-width:640px">${lines.map(([k, v]) =>
    `<tr><td style="border-bottom:1px solid #e3e8f0;color:#4b5875;white-space:nowrap;vertical-align:top"><b>${esc(k)}</b></td><td style="border-bottom:1px solid #e3e8f0;white-space:pre-wrap">${esc(v)}</td></tr>`).join("")}</table>
<p style="color:#4b5875">Reply to this email to answer ${esc(name)} directly. WhatsApp: <a href="https://wa.me/${phone.slice(1)}">${esc(phone)}</a></p>
<p style="color:#94a3b8;font-size:12px">Enquiry #${ins.data.id}</p></div>`;
  const text = lines.map(([k, v]) => `${k}: ${v}`).join("\n") + `\n\nReply to this email to answer ${name} directly.\nEnquiry #${ins.data.id}`;

  let emailed = false, emailError: string | null = null;
  try {
    const user = Deno.env.get("GMAIL_USER")!, pass = Deno.env.get("GMAIL_APP_PASSWORD")!;
    const t = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass } });
    await t.sendMail({
      from: `"EVGO Website" <${user}>`, to: Deno.env.get("ENQUIRY_TO") || "ukch@evgo.earth",
      replyTo: `"${name.replace(/"/g, "")}" <${email}>`, subject, text, html,
    });
    emailed = true;
  } catch (e) {
    emailError = String((e as Error)?.message || e).slice(0, 300);
    console.error("email failed", emailError);
  }
  await db.from("enquiries").update({ emailed, email_error: emailError }).eq("id", ins.data.id);

  // The enquiry is saved either way, so the visitor sees success.
  return json({ ok: true, id: ins.data.id });
});
