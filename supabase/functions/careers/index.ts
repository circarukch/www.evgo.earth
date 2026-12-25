// Supabase Edge Function "careers": receives a job application from careers.html, stores its
// files in the private bucket "job-applications", saves it to public.job_applications and
// emails it to EVGO with the files attached.
// Uses the same secrets as "enquiry" (GMAIL_USER, GMAIL_APP_PASSWORD, ENQUIRY_TO).
// Optional secret CAREERS_TO sends applications to a different mailbox.
// Deploy with "Verify JWT" OFF: the website calls it with the publishable key.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import nodemailer from "npm:nodemailer@6.9.16";
import { Buffer } from "node:buffer";

const MB = 1024 * 1024, MAX_FILE = 5 * MB, MAX_OTHER = 5, MAX_TOTAL = 15 * MB;
const BUCKET = "job-applications";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
// Extension -> content type and the first bytes a real file of that type starts with.
const TYPES: Record<string, { mime: string; magic: number[] }> = {
  pdf: { mime: "application/pdf", magic: [0x25, 0x50, 0x44, 0x46] },
  doc: { mime: "application/msword", magic: [0xd0, 0xcf, 0x11, 0xe0] },
  docx: { mime: DOCX, magic: [0x50, 0x4b, 0x03, 0x04] },
  jpg: { mime: "image/jpeg", magic: [0xff, 0xd8, 0xff] },
  jpeg: { mime: "image/jpeg", magic: [0xff, 0xd8, 0xff] },
  png: { mime: "image/png", magic: [0x89, 0x50, 0x4e, 0x47] },
};
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const bad = (error: string, status = 400) => json({ ok: false, error }, status);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const line = (v: unknown, max: number) => str(v, max).replace(/[\r\n]+/g, " ");
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

type Doc = { kind: string; name: string; path: string; size: number; mime: string; bytes: Uint8Array };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return bad("Method not allowed.", 405);
  if (Number(req.headers.get("content-length") || 0) > MAX_TOTAL + MB) return bad("Your files add up to more than 15 MB.", 413);

  let form: FormData, b: Record<string, unknown>;
  try {
    form = await req.formData();
    b = JSON.parse(String(form.get("application")));
    if (!b || typeof b !== "object") throw new Error();
  } catch { return bad("Invalid request."); }

  // Honeypot: bots fill the hidden "website" field. Pretend success.
  if (str(b.website, 200)) return json({ ok: true });

  const position = line(b.position, 120), name = line(b.name, 80), email = line(b.email, 120).toLowerCase();
  const phone = line(b.phone, 20), city = line(b.city, 80), experience = line(b.experience, 40);
  if (!position) return bad("Please choose a position.");
  if (name.length < 2) return bad("Please enter your full name.");
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(email)) return bad("Please enter a valid email address.");
  if (!/^\+\d{7,15}$/.test(phone)) return bad("Please enter a valid mobile number.");
  const details = (Array.isArray(b.details) ? b.details : []).slice(0, 20)
    .filter((d) => Array.isArray(d) && d.length === 2)
    .map((d) => [line(d[0], 80), line(d[1], 300)]).filter((d) => d[0] && d[1]) as [string, string][];
  const message = str(b.message, 2000);

  // Files: check count, size, type and that the content matches the type.
  const isFile = (f: unknown): f is File => f instanceof File && f.size > 0;
  const photo = form.getAll("photo").filter(isFile).slice(0, 1);
  const resume = form.getAll("resume").filter(isFile).slice(0, 1), others = form.getAll("files").filter(isFile);
  if (!photo.length) return bad("Please add your photo.");
  if (!resume.length) return bad("Please attach your resume.");
  if (others.length > MAX_OTHER) return bad(`You can attach up to ${MAX_OTHER} other files.`);
  const docs: Doc[] = [];
  let total = 0;
  for (const [kind, f] of [...photo.map((f) => ["Photo", f] as const), ...resume.map((f) => ["Resume", f] as const), ...others.map((f) => ["Other", f] as const)]) {
    const fname = line(f.name, 200).replace(/[\\/]/g, "_");
    const ext = (fname.match(/\.([a-z]+)$/i)?.[1] || "").toLowerCase(), type = TYPES[ext];
    if (!type) return bad(`“${fname}” cannot be attached. Please use PDF, Word, JPG or PNG.`);
    if (f.size > MAX_FILE) return bad(`“${fname}” is larger than 5 MB.`);
    if ((total += f.size) > MAX_TOTAL) return bad("Your files add up to more than 15 MB.");
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (!type.magic.every((m, i) => bytes[i] === m)) return bad(`“${fname}” does not open as a ${ext.toUpperCase()} file. Please check it and try again.`);
    const safe = fname.slice(0, -ext.length - 1).normalize("NFKD").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "file";
    docs.push({ kind, name: fname, path: `${docs.length + 1}-${safe}.${ext}`, size: f.size, mime: type.mime, bytes });
  }

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  // Simple abuse limit per hour: 10 applications from one IP (shared networks), 5 from one email.
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim().slice(0, 64);
  const since = new Date(Date.now() - 3600_000).toISOString();
  const recent = (col: string, v: string) =>
    db.from("job_applications").select("id", { count: "exact", head: true }).eq(col, v).gte("created_at", since);
  const [byIp, byEmail] = await Promise.all([ip ? recent("ip", ip) : Promise.resolve({ count: 0 }), recent("email", email)]);
  if ((byIp.count ?? 0) >= 10 || (byEmail.count ?? 0) >= 5) return bad("Too many applications in a short time. Please try again later.", 429);

  const ins = await db.from("job_applications").insert({
    position, full_name: name, email, phone, city, experience, details, message,
    ip, user_agent: (req.headers.get("user-agent") || "").slice(0, 300),
  }).select("id").single();
  if (ins.error) { console.error(ins.error); return bad("Could not save your application. Please try again.", 500); }
  const id = ins.data.id;

  for (const d of docs) d.path = `${id}/${d.path}`;
  const ups = await Promise.all(docs.map((d) => db.storage.from(BUCKET).upload(d.path, d.bytes, { contentType: d.mime })));
  const saved = ups.every((u) => !u.error) &&
    !(await db.from("job_applications").update({ files: docs.map(({ kind, name, path, size }) => ({ kind, name, path, size })) }).eq("id", id)).error;
  if (!saved) {
    // Undo, so the applicant can simply try again.
    console.error("file save failed", ups.map((u) => u.error?.message).filter(Boolean));
    await db.storage.from(BUCKET).remove(docs.map((d) => d.path));
    await db.from("job_applications").delete().eq("id", id);
    return bad("Could not save your files. Please try again.", 500);
  }

  const lines: [string, string][] = [
    ["Position", position], ["Name", name], ["Mobile", phone], ["Email", email], ["City", city], ["Experience", experience],
    ...details, ["Message", message], ["Attached", docs.map((d) => `${d.kind}: ${d.name}`).join("\n")],
  ].filter((l) => l[1]) as [string, string][];
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0f172a">
<h2 style="color:#0b1f4d;margin:0 0 12px">New job application: ${esc(position)}</h2>
<table cellpadding="8" style="border-collapse:collapse;max-width:640px">${lines.map(([k, v]) =>
    `<tr><td style="border-bottom:1px solid #e3e8f0;color:#4b5875;vertical-align:top"><b>${esc(k)}</b></td><td style="border-bottom:1px solid #e3e8f0;white-space:pre-wrap">${esc(v)}</td></tr>`).join("")}</table>
<p style="color:#4b5875">Reply to this email to answer ${esc(name)} directly. WhatsApp: <a href="https://wa.me/${phone.slice(1)}">${esc(phone)}</a></p>
<p style="color:#94a3b8;font-size:12px">Application #${id}. Open attachments with care: they were sent through a public form.</p></div>`;

  let emailed = false, emailError: string | null = null;
  try {
    const user = Deno.env.get("GMAIL_USER")!, pass = Deno.env.get("GMAIL_APP_PASSWORD")!;
    const t = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass } });
    await t.sendMail({
      from: `"EVGO Careers" <${user}>`, to: Deno.env.get("CAREERS_TO") || Deno.env.get("ENQUIRY_TO") || "ukch@evgo.earth",
      replyTo: { name, address: email }, subject: `Job application: ${position} | ${name}`, html,
      text: lines.map(([k, v]) => `${k}: ${v}`).join("\n") + `\n\nApplication #${id}`,
      attachments: docs.map((d) => ({ filename: d.name, content: Buffer.from(d.bytes), contentType: d.mime })),
    });
    emailed = true;
  } catch (e) {
    emailError = String((e as Error)?.message || e).slice(0, 300);
    console.error("email failed", emailError);
  }
  await db.from("job_applications").update({ emailed, email_error: emailError }).eq("id", id);

  // The application is saved either way, so the applicant sees success.
  return json({ ok: true, id });
});
