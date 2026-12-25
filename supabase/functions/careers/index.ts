// Supabase Edge Function "careers": receives a job application from careers.html, stores its
// files in the private bucket "job-applications", saves it to public.job_applications and
// emails it to EVGO with the files attached. The applicant gets a confirmation email with a private
// link to correct the application for 7 days; a correction updates the same application.
// Uses the same secrets as "enquiry" (GMAIL_USER, GMAIL_APP_PASSWORD, ENQUIRY_TO).
// Optional secret CAREERS_TO sends applications to a different mailbox.
// Deploy with "Verify JWT" OFF: the website calls it with the publishable key.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import nodemailer from "npm:nodemailer@6.9.16";
import { Buffer } from "node:buffer";

const MB = 1024 * 1024, MAX_FILE = 5 * MB, MAX_OTHER = 5, MAX_TOTAL = 15 * MB;
const BUCKET = "job-applications";
const PAGE = "https://www.evgo.earth/careers.html";
const EDIT_DAYS = 7, MAX_EDITS = 10;
const LINK_DEAD = "This edit link has expired or is no longer valid. Please email your correction to ukch@evgo.earth.";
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

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const newToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const hash = async (t: string) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))));

// The application form is the applicant's resume. Dates are "2021-03", or "Present" for a job they still have.
type Resume = {
  work: { employer: string; role: string; from: string; to: string; did: string }[];
  education: { qualification: string; subject: string; institute: string; year: string }[];
  skills: string[]; languages: string[]; certificates: string;
};
// deno-lint-ignore no-explicit-any
const items = (v: unknown, max: number): any[] => (Array.isArray(v) ? v : []).slice(0, max).filter((x) => x);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DATE = /^(19|20)\d\d-(0[1-9]|1[0-2])$/;
const when = (d: string) => (d === "Present" ? d : `${MONTHS[Number(d.slice(5)) - 1]} ${d.slice(0, 4)}`);
function readResume(v: Record<string, unknown>): Resume {
  return {
    work: items(v.work, 6).map((w) => ({
      employer: line(w.employer, 100), role: line(w.role, 100), from: line(w.from, 7), to: line(w.to, 7), did: str(w.did, 600),
    })),
    education: items(v.education, 4).map((e) => ({
      qualification: line(e.qualification, 40), subject: line(e.subject, 100), institute: line(e.institute, 120), year: line(e.year, 20),
    })),
    skills: items(v.skills, 40).map((s) => line(s, 300)).filter(Boolean),
    languages: items(v.languages, 20).map((s) => line(s, 120)).filter(Boolean),
    certificates: str(v.certificates, 500),
  };
}
const jobTitle = (w: Resume["work"][0]) => `${w.role}, ${w.employer}`;
const jobDates = (w: Resume["work"][0]) => `${when(w.from)} to ${when(w.to)}`;
const eduTitle = (e: Resume["education"][0]) => e.qualification + (e.subject ? `, ${e.subject}` : "");
const eduPlace = (e: Resume["education"][0]) => `${e.institute} (${e.year})`;
// The resume as [label, text] lines, for the plain text email and to see what a correction changed.
const resumeLines = (r: Resume | null): [string, string][] => !r?.education ? [] : [
  ...r.work.map((w, i) => [`Job ${i + 1}`, `${jobTitle(w)}\n${jobDates(w)}\n${w.did}`] as [string, string]),
  ...r.education.map((e, i) => [`Education ${i + 1}`, `${eduTitle(e)}\n${eduPlace(e)}`] as [string, string]),
  ["Skills", r.skills.join(", ")], ["Languages", r.languages.join(", ")], ["Certificates and licences", r.certificates]];

type Saved = { kind: string; name: string; path: string; size: number };
type Doc = { kind: string; name: string; path: string; size: number; mime: string; bytes: Uint8Array };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return bad("Method not allowed.", 405);
  if (Number(req.headers.get("content-length") || 0) > MAX_TOTAL + MB) return bad("Your files add up to more than 15 MB.", 413);

  let form: FormData, b: Record<string, unknown>;
  try {
    form = await req.formData();
    b = JSON.parse(String(form.get("application") || "{}"));
    if (!b || typeof b !== "object") throw new Error();
  } catch { return bad("Invalid request."); }

  // Honeypot: bots fill the hidden "website" field. Pretend success.
  if (str(b.website, 200)) return json({ ok: true });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  // A correction carries the private token of the application it changes.
  let token = str(form.get("token"), 64);
  // deno-lint-ignore no-explicit-any
  let old: any = null;
  if (token) {
    if (!/^[a-f0-9]{64}$/.test(token)) return bad(LINK_DEAD, 410);
    const found = await db.from("job_applications").select("*").eq("edit_token_hash", await hash(token))
      .gt("edit_expires_at", new Date().toISOString()).maybeSingle();
    if (found.error) { console.error(found.error); return bad("Could not open your application. Please try again.", 500); }
    old = found.data;
    if (!old) return bad(LINK_DEAD, 410);
  }
  if (form.get("action") === "load") {
    if (!old) return bad(LINK_DEAD, 410);
    // Files are listed by name only; the files themselves are never sent back.
    return json({ ok: true, id: old.id, files: old.files, application: {
      position: old.position, name: old.full_name, email: old.email, phone: old.phone, city: old.city,
      experience: old.experience, details: old.details, resume: old.resume, message: old.message,
    } });
  }
  if (old && old.edits >= MAX_EDITS) return bad("This application has been changed too many times. Please email your correction to ukch@evgo.earth.", 429);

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
  const cv = b.resume && typeof b.resume === "object" ? readResume(b.resume as Record<string, unknown>) : null;
  if (cv) {
    if (experience !== "Fresher" && !cv.work.length) return bad("Please add your current or latest job.");
    if (cv.work.some((w) => !w.employer || !w.role || !w.did || !DATE.test(w.from) || !(w.to === "Present" || DATE.test(w.to)))) return bad("Please complete the details of each job.");
    if (!cv.education.length || cv.education.some((e) => !e.qualification || !e.institute || !e.year)) return bad("Please complete your education details.");
    if (!cv.skills.length) return bad("Please add at least one skill.");
    if (!cv.languages.length) return bad("Please add at least one language.");
  }

  // Files: check count, size, type and that the content matches the type.
  const isFile = (f: unknown): f is File => f instanceof File && f.size > 0;
  const photo = form.getAll("photo").filter(isFile).slice(0, 1);
  const resume = form.getAll("resume").filter(isFile).slice(0, 1), others = form.getAll("files").filter(isFile);
  // On a correction, files already saved stay unless they are replaced or removed.
  const keep = Array.isArray(b.keep) ? b.keep : [];
  const before: Saved[] = old?.files ?? [];
  const kept = before.filter((f) =>
    f.kind === "Photo" ? !photo.length : f.kind === "Resume" && !cv ? !resume.length : keep.includes(f.path));
  const have = (kind: string) => kept.some((f) => f.kind === kind);
  if (!photo.length && !have("Photo")) return bad("Please add your photo.");
  // Until the page with the resume questions is live, the earlier page still sends a resume file instead.
  if (!cv && !resume.length && !have("Resume")) return bad("Please attach your resume.");
  if (others.length + kept.filter((f) => f.kind === "Other").length > MAX_OTHER) return bad(`You can attach up to ${MAX_OTHER} other files.`);
  const docs: Doc[] = [];
  let total = kept.reduce((n, f) => n + f.size, 0);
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

  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim().slice(0, 64);
  const row = { position, full_name: name, email, phone, city, experience, details, message, resume: cv ?? old?.resume ?? {} };
  const expires = old?.edit_expires_at ?? new Date(Date.now() + EDIT_DAYS * 86400_000).toISOString();
  // A new application, or a changed email address, gets a new link. The link sent to the old address stops working.
  const freshToken = !old || old.email !== email;
  if (freshToken) token = newToken();
  const tokenFields = { edit_token_hash: await hash(token), edit_expires_at: expires };

  // What a correction changed: [field, old, new]
  const fields = (r: typeof row): [string, string][] => [
    ["Position", r.position], ["Name", r.full_name], ["Mobile", r.phone], ["Email", r.email], ["City", r.city], ["Experience", r.experience],
    ...(r.details as [string, string][]).filter((d) => d[0] !== "Applicant ticked"),
    ...resumeLines(r.resume), ["About the applicant", r.message]];
  const changes: [string, string, string][] = [];
  if (old) {
    const was = new Map(fields(old)), now = new Map(fields(row));
    for (const k of new Set([...was.keys(), ...now.keys()])) {
      if ((was.get(k) || "") !== (now.get(k) || "")) changes.push([k, was.get(k) || "", now.get(k) || ""]);
    }
    const gone = before.filter((f) => !kept.includes(f));
    if (gone.length || docs.length) changes.push(["Files", gone.map((f) => f.name).join(", "), docs.map((d) => d.name).join(", ")]);
    if (!changes.length) return json({ ok: true, id: old.id, token, files: before, unchanged: true });
  }

  let id: number, version = 0;
  if (old) { id = old.id; version = old.edits + 1; } else {
    // Simple abuse limit per hour: 10 applications from one IP (shared networks), 5 from one email.
    const since = new Date(Date.now() - 3600_000).toISOString();
    const recent = (col: string, v: string) =>
      db.from("job_applications").select("id", { count: "exact", head: true }).eq(col, v).gte("created_at", since);
    const [byIp, byEmail] = await Promise.all([ip ? recent("ip", ip) : Promise.resolve({ count: 0 }), recent("email", email)]);
    if ((byIp.count ?? 0) >= 10 || (byEmail.count ?? 0) >= 5) return bad("Too many applications in a short time. Please try again later.", 429);
    const ins = await db.from("job_applications").insert({
      ...row, ...tokenFields, ip, user_agent: (req.headers.get("user-agent") || "").slice(0, 300),
    }).select("id").single();
    if (ins.error) { console.error(ins.error); return bad("Could not save your application. Please try again.", 500); }
    id = ins.data.id;
  }

  for (const d of docs) d.path = `${id}/${version ? `v${version}-${newToken().slice(0, 6)}-` : ""}${d.path}`;
  const files: Saved[] = [...kept, ...docs.map(({ kind, name, path, size }) => ({ kind, name, path, size }))];
  const ups = await Promise.all(docs.map((d) => db.storage.from(BUCKET).upload(d.path, d.bytes, { contentType: d.mime })));
  let saved = ups.every((u) => !u.error);
  if (saved) {
    const now = new Date().toISOString();
    const q = db.from("job_applications").update(old
      ? { ...row, ...tokenFields, files, edits: version, updated_at: now, history: [...old.history, { at: now, changes }] }
      : { files }).eq("id", id);
    // "edits" must still be what we read, so two corrections sent together cannot overwrite each other.
    const up = await (old ? q.eq("edits", old.edits) : q).select("id");
    if (up.error) console.error(up.error);
    saved = !up.error && up.data.length === 1;
  }
  if (!saved) {
    // Undo, so the applicant can simply try again. A correction leaves the earlier application as it was.
    console.error("save failed", ups.map((u) => u.error?.message).filter(Boolean));
    if (docs.length) await db.storage.from(BUCKET).remove(docs.map((d) => d.path));
    if (!old) await db.from("job_applications").delete().eq("id", id);
    return bad("Could not save your application. Please try again.", 500);
  }

  // EVGO's email always carries the complete set of files, so the latest email is all you need.
  for (const f of kept) {
    const got = await db.storage.from(BUCKET).download(f.path);
    if (got.data) docs.push({ ...f, mime: got.data.type, bytes: new Uint8Array(await got.data.arrayBuffer()) });
    else console.error("could not attach", f.path);
  }
  const replaced = before.filter((f) => !kept.includes(f)).map((f) => f.path);
  if (replaced.length) await db.storage.from(BUCKET).remove(replaced);

  const isPhoto = (d: Doc) => d.kind === "Photo";
  const cell = 'style="border-bottom:1px solid #e3e8f0;white-space:pre-wrap;vertical-align:top"';
  const head = 'style="border-bottom:1px solid #e3e8f0;color:#4b5875;vertical-align:top"';
  const cvNow = row.resume as Resume, cvLines = resumeLines(cvNow);
  const ticked = details.filter((d) => d[0] === "Applicant ticked");
  const facts = ([["Position", position], ["City", city], ["Experience", experience], ...details.filter((d) => !ticked.includes(d))] as [string, string][]).filter((l) => l[1]);
  const after = ([["Attached", files.map((d) => d.name).join("\n")], ...ticked] as [string, string][]).filter((l) => l[1]);
  const lines = ([["Name", name], ["Mobile", phone], ["Email", email], ...facts, ["About the applicant", message], ...cvLines, ...after] as [string, string][]).filter((l) => l[1]);
  // EVGO's email is laid out as a resume: photo and contact details, then work, education and skills.
  const table = (rows: [string, string][]) => `<table cellpadding="8" style="border-collapse:collapse;width:100%;font-size:14px">${rows.map(([k, v]) =>
    `<tr><td width="130" ${head}>${esc(k)}</td><td ${cell}>${esc(v)}</td></tr>`).join("")}</table>`;
  const section = (t: string, body: string) => body && `<h3 style="color:#0c7a69;font-size:15px;margin:22px 0 8px;padding-bottom:4px;border-bottom:2px solid #12a08a">${t}</h3>${body}`;
  const block = (t: string, sub: string, body = "") => `<div style="margin:0 0 12px"><b>${esc(t)}</b><div style="color:#4b5875">${esc(sub)}</div>${body && `<div style="white-space:pre-wrap;margin-top:3px">${esc(body)}</div>`}</div>`;
  const para = (t: string) => t && `<div style="white-space:pre-wrap">${esc(t)}</div>`;
  const cvHtml = section("About", para(message)) + (cvLines.length ? section("Work", cvNow.work.map((w) => block(jobTitle(w), jobDates(w), w.did)).join("")) +
    section("Education", cvNow.education.map((e) => block(eduTitle(e), eduPlace(e))).join("")) + section("Skills", para(cvNow.skills.join(", "))) +
    section("Languages", para(cvNow.languages.join(", "))) + section("Certificates and licences", para(cvNow.certificates)) : "");
  const title = old ? `Updated application #${id}: ${position}` : `New job application: ${position}`;
  const changed = old ? `<div style="background:#fff7e6;border:1px solid #f3d9a4;border-radius:8px;padding:12px 16px;margin:0 0 16px;max-width:640px">
<b>The applicant corrected this application. It replaces the earlier email.</b>
<table cellpadding="6" style="border-collapse:collapse;font-size:14px">${changes.map(([k, a, z]) =>
    `<tr><td><b>${esc(k)}</b></td><td style="white-space:pre-wrap"><s style="color:#94a3b8">${esc(a || "(empty)")}</s> &rarr; <b>${esc(z || "(removed)")}</b></td></tr>`).join("")}</table></div>` : "";
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0f172a">
<h2 style="color:#0b1f4d;margin:0 0 12px">${esc(title)}</h2>${changed}
<div style="max-width:640px"><table cellpadding="0" style="margin:0 0 12px"><tr>
${docs.some(isPhoto) ? `<td style="padding-right:16px"><img src="cid:photo" width="96" height="96" alt="Photo of the applicant" style="border-radius:48px;display:block"></td>` : ""}
<td><div style="font-size:22px;font-weight:bold;color:#0b1f4d">${esc(name)}</div>
<div style="margin-top:4px">WhatsApp: <a href="https://wa.me/${phone.slice(1)}">${esc(phone)}</a><br>Email: <a href="mailto:${esc(email)}">${esc(email)}</a></div></td></tr></table>
${table(facts)}${cvHtml}${section("Application", table(after))}</div>
<p style="color:#4b5875">Reply to this email to answer ${esc(name)} directly.</p>
<p style="color:#94a3b8;font-size:12px">Application #${id}. Open attachments with care: they were sent through a public form.</p></div>`;

  // The applicant's email has fixed wording only (nothing typed into the form), so the form
  // cannot be used to send someone else a message of the sender's choosing.
  const link = `${PAGE}#edit=${token}`;
  const until = new Date(expires).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" });
  const did = old ? "We have updated your job application." : "Thank you for applying to EVGO. We have received your application.";
  const applicantHtml = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#0f172a;max-width:560px">
<h2 style="color:#0b1f4d;margin:0 0 12px">${did}</h2>
<p>Your application number is <b>#${id}</b>. We will contact you if your profile suits the position.</p>
<p><b>Need to correct something?</b> Use the button below to change your details or files. It works until ${until}.</p>
<p><a href="${link}" style="display:inline-block;background:#12a08a;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:8px">Edit my application</a></p>
<p style="color:#4b5875;font-size:13px">This link is private and opens your application, so please do not forward it. If you did not apply to EVGO, you can ignore this email.</p>
<p style="color:#4b5875;font-size:13px">EVGO Private Limited, Vijayawada | www.evgo.earth</p></div>`;

  const user = Deno.env.get("GMAIL_USER")!, pass = Deno.env.get("GMAIL_APP_PASSWORD")!;
  const to = Deno.env.get("CAREERS_TO") || Deno.env.get("ENQUIRY_TO") || "ukch@evgo.earth", from = `"EVGO Careers" <${user}>`;
  const send = async (mail: Record<string, unknown>): Promise<string | null> => {
    try {
      const t = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass } });
      await t.sendMail({ from, ...mail });
      return null;
    } catch (e) {
      const m = String((e as Error)?.message || e).slice(0, 300);
      console.error("email failed", m);
      return m;
    }
  };
  const [emailError, applicantError] = await Promise.all([
    send({
      to, replyTo: { name, address: email }, subject: `${old ? `UPDATED job application #${id}` : "Job application"}: ${position} | ${name}`, html,
      text: `${title}\n\n` + (old ? "Corrected by the applicant:\n" + changes.map(([k, a, z]) => `${k}: ${a || "(empty)"} -> ${z || "(removed)"}`).join("\n") + "\n\n" : "") +
        lines.map(([k, v]) => `${k}: ${v}`).join("\n") + `\n\nApplication #${id}`,
      attachments: docs.map((d) => ({ filename: d.name, content: Buffer.from(d.bytes), contentType: d.mime, ...(isPhoto(d) ? { cid: "photo" } : {}) })),
    }),
    send({
      to: email, replyTo: to, subject: old ? `Your EVGO job application #${id} is updated` : `Your EVGO job application #${id}`, html: applicantHtml,
      text: `${did}\n\nYour application number is #${id}. We will contact you if your profile suits the position.\n\nNeed to correct something? Open this private link until ${until}:\n${link}\n\nPlease do not forward this link. If you did not apply to EVGO, you can ignore this email.`,
    }),
  ]);
  await db.from("job_applications").update({ emailed: !emailError, email_error: emailError }).eq("id", id);

  // The application is saved either way, so the applicant sees success.
  return json({ ok: true, id, token, files, confirmed: !applicantError });
});
