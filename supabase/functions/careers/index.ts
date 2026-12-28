// Supabase Edge Function "careers": receives a job application from careers.html, stores its
// files in the private bucket "job-applications", saves it to public.job_applications and
// emails it to EVGO with the files attached. The applicant gets a confirmation email with a private
// link to correct the application for 7 days; a correction updates the same application.
// EVGO's email also carries the whole application as a PDF. The private page applications/
// asks this function for the same PDF (action "pdf"), to email an applicant for missing details (action "ask"), to say that
// the role is closed (action "closed"), and to make or email a job offer (actions "offerpdf" and "offer").
// Uses the same secrets as "enquiry" (GMAIL_USER, GMAIL_APP_PASSWORD, ENQUIRY_TO).
// Optional secret CAREERS_TO sends applications to a different mailbox.
// Deploy with "Verify JWT" OFF: the website calls it with the publishable key.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import nodemailer from "npm:nodemailer@6.9.16";
import { Buffer } from "node:buffer";

const MB = 1024 * 1024, MAX_FILE = 5 * MB, MAX_OTHER = 5, MAX_TOTAL = 15 * MB;
const BUCKET = "job-applications";
const PAGE = "https://www.evgo.earth/careers.html";
const VIEWER = "https://www.evgo.earth/applications/";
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
type Application = {
  id: number; created_at: string; updated_at?: string | null; position: string; full_name: string; email: string; phone: string;
  city: string; experience: string; details: [string, string][]; message: string | null; files: Saved[]; resume: Resume | null;
};
type Doc = { kind: string; name: string; path: string; size: number; mime: string; bytes: Uint8Array };

// The application as a PDF: attached to EVGO's email, and downloaded from the private page applications/.
// Fonts and logo come from the website (assets/pdf). Hind Guntur covers English and Telugu, Hind covers Hindi.
const PDF_ASSETS = "https://www.evgo.earth/assets/pdf/";
const assetCache = new Map<string, Promise<Buffer>>();
const asset = (name: string) => {
  let got = assetCache.get(name);
  if (!got) {
    got = fetch(PDF_ASSETS + name, { signal: AbortSignal.timeout(8000) }).then(async (r) => {
      if (!r.ok) throw new Error(`${name}: ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    });
    got.catch(() => assetCache.delete(name)); // try again next time
    assetCache.set(name, got);
  }
  return got;
};
const ist = (t: string) => new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) + " IST";
const pdfName = (a: Application) => `EVGO-Application-${a.id}-${a.full_name.normalize("NFKD").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)}.pdf`.replace("-.pdf", ".pdf");

const NAVY = "#0b1f4d", TEAL = "#0c7a69", INK = "#0f172a", GREY = "#4b5875", RED = "#c2410c";
const L = 48, W = 595.28 - 2 * L, BOTTOM = 841.89 - 62; // left edge, text width and lowest text line of an A4 page

// An empty page with EVGO's logo, and the tools to write on it. "content" is only searched for Hindi letters.
async function sheet(o: { title: string; content: unknown; warning: string; ref: string; footer: string }) {
  const hindi = /[\u0900-\u097F]/.test(JSON.stringify(o.content));
  const [{ default: PDFDocument }, regular, bold, logo, hindiRegular, hindiBold] = await Promise.all([
    import("npm:pdfkit@0.17.2"), asset("HindGuntur-Regular.ttf"), asset("HindGuntur-Bold.ttf"), asset("logo.jpg"),
    hindi ? asset("Hind-Regular.ttf") : null, hindi ? asset("Hind-Bold.ttf") : null,
  ]);
  // deno-lint-ignore no-explicit-any
  const doc: any = new PDFDocument({ size: "A4", margins: { top: 40, bottom: 62, left: L, right: L }, bufferPages: true, font: regular as any,
    info: { Title: o.title, Author: "EVGO Private Limited" } });
  const parts: Buffer[] = [];
  const done = new Promise<Buffer>((ok, no) => { doc.on("data", (c: Buffer) => parts.push(c)); doc.on("end", () => ok(Buffer.concat(parts))); doc.on("error", no); });
  doc.registerFont("r", regular); doc.registerFont("b", bold);
  if (hindi) { doc.registerFont("hr", hindiRegular); doc.registerFont("hb", hindiBold); }
  const style = (f: "r" | "b", size: number, color: string, t: string) => doc.font(/[\u0900-\u097F]/.test(t) ? "h" + f : f).fontSize(size).fillColor(color);
  // Line by line, so each line gets the font of its script. These fonts leave room for Telugu; other lines sit closer.
  const write = (t: string, f: "r" | "b", size: number, color: string, x = L, w = W) => {
    for (const l of t.split(/\r?\n/)) style(f, size, color, l).text(l || " ", x, doc.y, { width: w, lineGap: /[\u0C00-\u0C7F]/.test(l) ? 0 : -size * 0.28 });
  };
  const room = (h: number) => { if (doc.y + h > BOTTOM) doc.addPage(); };

  doc.image(logo, L, 40, { height: 30 });
  style("b", 9, RED, "").text(o.warning, L, 42, { width: W, align: "right" });
  style("r", 9, GREY, "").text(o.ref, L, 55, { width: W, align: "right" });
  doc.rect(L, 80, W, 3).fill(doc.linearGradient(L, 80, L + W, 80).stop(0, "#0a6fb5").stop(0.55, "#12a08a").stop(1, "#6cc24a"));
  doc.y = 104;

  const finish = () => {
    const pages = doc.bufferedPageRange().count;
    for (let i = 0; i < pages; i++) {
      doc.switchToPage(i); doc.page.margins.bottom = 0; // the footer sits in the bottom margin
      doc.moveTo(L, 800).lineTo(L + W, 800).lineWidth(0.6).stroke("#e3e8f0");
      style("r", 8.5, GREY, "").text("EVGO Private Limited, Vijayawada | www.evgo.earth", L, 806, { lineBreak: false });
      doc.text(`${o.footer} | Page ${i + 1} of ${pages}`, L, 806, { width: W, align: "right", lineBreak: false });
    }
    doc.end();
    return done;
  };
  // The applicant's photo in a circle
  const face = (photo: Uint8Array, x: number, y: number, size: number) => {
    const r = size / 2;
    doc.save().circle(x + r, y + r, r).clip().image(Buffer.from(photo), x, y, { width: size, height: size }).restore();
    doc.circle(x + r, y + r, r).lineWidth(1.2).stroke("#12a08a");
  };
  return { doc, style, write, room, face, finish };
}

async function makePdf(a: Application, photo?: Uint8Array): Promise<Buffer> {
  const { doc, style, write, room, face, finish } = await sheet({
    title: `EVGO job application #${a.id}: ${a.full_name}`, content: a, warning: "HIGHLY CONFIDENTIAL | Do not share with others.",
    ref: `Application #${a.id} | Received ${ist(a.created_at)}`, footer: `Highly confidential | Application #${a.id}`,
  });
  const X = photo ? L + 98 : L, XW = W - (X - L);
  if (photo) face(photo, L, 100, 80);
  write(a.full_name, "b", 21, NAVY, X, XW);
  write(a.position, "b", 11.5, TEAL, X, XW);
  write(`${a.phone}   |   ${a.email}`, "r", 10.5, INK, X, XW);
  write([a.city, a.experience && `Experience: ${a.experience}`, ...a.details.filter((d) => d[0] !== "Applicant ticked").map((d) => d.join(": "))].filter(Boolean).join("   |   "), "r", 10.5, GREY, X, XW);
  doc.y = Math.max(doc.y + 4, 188);

  const heading = (t: string) => {
    room(60); doc.y += 10;
    write(t, "b", 12, TEAL); doc.y += 2;
    doc.moveTo(L, doc.y).lineTo(L + W, doc.y).lineWidth(0.8).stroke("#bfe3da"); doc.y += 5;
  };
  const para = (t: string, body: string) => { if (body) { heading(t); write(body, "r", 10.5, INK); } };
  // Title on the left, dates on the right, text under it
  const entry = (title: string, side: string, sub: string, body = "") => {
    room(44);
    const y = doc.y;
    style("r", 10, GREY, side).text(side, L, y + 1, { width: W, align: "right" });
    doc.y = y; write(title, "b", 11, INK, L, W - 130);
    if (sub) write(sub, "r", 10.5, GREY, L, W - 130);
    if (body) write(body, "r", 10.5, INK);
    doc.y += 7;
  };
  const cv = a.resume;
  para("About", a.message || "");
  if (cv?.education) {
    if (cv.work.length) { heading("Work"); cv.work.forEach((w) => entry(w.role, jobDates(w), w.employer, w.did)); }
    heading("Education"); cv.education.forEach((e) => entry(eduTitle(e), e.year, e.institute));
    para("Skills", cv.skills.join(", "));
    para("Languages", cv.languages.join(", "));
    para("Certificates and licences", cv.certificates);
  }
  const papers = a.files.filter((f) => f.kind !== "Photo").map((f) => f.name).join(", ");
  const ticked = a.details.find((d) => d[0] === "Applicant ticked")?.[1];
  heading("Application");
  for (const [k, v] of [["Documents sent", papers || "None"], ["Last corrected", a.updated_at ? ist(a.updated_at) : ""], ["Applicant ticked", ticked || ""]]) {
    if (!v) continue;
    room(30);
    const y = doc.y;
    style("r", 9.5, GREY, "").text(k, L, y); doc.y = y;
    write(v, "r", 9.5, INK, L + 104, W - 104); doc.y += 3;
  }

  return finish();
}

// ---------- Job offer ----------
type Offer = {
  role: string; type: string; place: string; joining: string; accept_by: string; ctc: number; take_home: number;
  salary: string; duties: string; terms: string; signer: string; signer_title: string;
};
const DAY = /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
// Terms in [square brackets] are samples that EVGO has not confirmed: a draft shows them, but they cannot be sent.
function readOffer(v: Record<string, unknown>, draft: boolean): Offer | string {
  const o = {
    role: line(v.role, 100), type: line(v.type, 60), place: line(v.place, 160), joining: line(v.joining, 10), accept_by: line(v.accept_by, 10),
    ctc: Math.round(Number(v.ctc) || 0), take_home: Math.round(Number(v.take_home) || 0),
    salary: str(v.salary, 6001), duties: str(v.duties, 3000), terms: str(v.terms, 8000), signer: line(v.signer, 80), signer_title: line(v.signer_title, 80),
  };
  if (!o.role) return "Please enter the position.";
  if (!o.place) return "Please enter the place of work.";
  if (!DAY.test(o.joining)) return "Please choose the joining date.";
  if (!DAY.test(o.accept_by)) return "Please choose the date to accept by.";
  if (o.accept_by > o.joining) return "The date to accept by must be on or before the joining date.";
  if (!(o.ctc >= 12_000 && o.ctc <= 99_999_999)) return "Please enter the CTC for a full year in rupees.";
  if (!(o.take_home >= 1_000)) return "Please enter the monthly take home in rupees.";
  if (o.take_home * 12 > o.ctc) return "Twelve months of take home is more than the yearly CTC. Please check both amounts.";
  if (o.salary.length > 6000) return "The salary details are too long for the letter. Please shorten them.";
  if (!o.terms) return "Please enter the terms and conditions.";
  if (draft) return { ...o, signer: o.signer || "[Name]", signer_title: o.signer_title || "[Title]" };
  if (!o.signer || !o.signer_title) return "Please enter who signs the letter, and their title.";
  if (/[[\]]/.test(Object.values(o).join(" "))) return "Some terms are still in [brackets]. Please check them first.";
  return o;
}
const rupees = (n: number) => "₹" + n.toLocaleString("en-IN");
const ONES = "Zero One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen".split(" ");
const TENS = "Twenty Thirty Forty Fifty Sixty Seventy Eighty Ninety".split(" ");
function words(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10) - 2] + (n % 10 ? " " + ONES[n % 10] : "");
  for (const [size, name] of [[1e7, "Crore"], [1e5, "Lakh"], [1e3, "Thousand"], [100, "Hundred"]] as [number, string][]) {
    if (n >= size) return `${words(Math.floor(n / size))} ${name}${n % size ? " " + words(n % size) : ""}`;
  }
  return "";
}
const offerName = (a: Application) => pdfName(a).replace("Application", "Job-Offer");

async function makeOffer(a: Application, o: Offer, sent: string | null, photo?: Uint8Array): Promise<Buffer> {
  const { doc, style, write, room, face, finish } = await sheet({
    title: `EVGO job offer: ${a.full_name}`, content: [a.full_name, a.city, o], warning: sent ? "PRIVATE AND CONFIDENTIAL" : "DRAFT | Not yet sent",
    ref: `Ref: EVGO-OFFER-${a.id} | ${day(sent || new Date().toISOString())}`, footer: sent ? "Private and confidential" : "DRAFT",
  });
  const gap = (n = 7) => { doc.y += n; };
  const heading = (t: string) => { room(60); gap(9); write(t, "b", 12, TEAL); gap(3); };
  const nameW = photo ? W - 100 : W; // the photo is at the top right
  if (photo) face(photo, L + W - 80, 98, 80);
  write("Job offer", "b", 20, NAVY, L, nameW); gap();
  write(a.full_name, "b", 11, INK, L, nameW);
  write([a.city, a.phone, a.email].filter(Boolean).join("   |   "), "r", 10.5, GREY, L, nameW); gap(9);
  if (photo) doc.y = Math.max(doc.y, 184);
  write(`Dear ${a.full_name},`, "r", 10.5, INK); gap();
  write(`Thank you for your interest in EVGO. We are pleased to offer you the position of ${o.role} at EVGO Private Limited, on the terms below.`, "r", 10.5, INK); gap();

  // A salary table has its columns 2 or more spaces apart (applications/letters.js lines them up)
  const table = o.salary.split(/\r?\n/).filter((t) => !/^[-=_\s]{4,}$/.test(t) || !t.trim()).map((t) => t.trim().split(/ {2,}/));
  const columns = Math.max(...table.map((c) => c.length)) - 1, isTable = columns > 0 && table.filter((c) => c.length > 1).length > 1;
  const rows: [string, string][] = [
    ["Position", o.role], ["Employment", o.type], ["Place of work", o.place], ["Joining date", day(o.joining)],
    ["CTC (cost to company)", `${rupees(o.ctc)} per year\nRupees ${words(o.ctc)} only`],
    ["Take home", `${rupees(o.take_home)} per month, approximately, after deductions`],
    ["Salary details", isTable ? "" : o.salary],
  ];
  for (const [k, v] of rows) {
    if (!v) continue;
    room(24 + 14 * v.split("\n").length);
    const y = doc.y + 5;
    style("r", 10.5, GREY, "").text(k, L, y); doc.y = y;
    write(v, /^(CTC|Take)/.test(k) ? "b" : "r", 10.5, INK, L + 140, W - 140); gap(4);
    doc.moveTo(L, doc.y).lineTo(L + W, doc.y).lineWidth(0.6).stroke("#e3e8f0");
  }

  if (isTable) {
    const cw = Math.min(110, 300 / columns), name = W - columns * cw - 16;
    const heightOf = (c: string[]) => c[0] ? Math.max(style("r", 10, INK, c[0]).heightOfString(c[0], { width: c.length > 1 ? name : W - 16, lineGap: -2.8 }), 13) + 2 : 5;
    const title = table[0].length === 1 ? table.shift()![0] : "Salary details";
    room(Math.min(36 + table.reduce((h, c) => h + heightOf(c), 0), BOTTOM - 60)); // on one page when it fits
    heading(title);
    for (const c of table) {
      const h = heightOf(c), top = /^\D*$/.test(c.slice(1).join("")) && c.length > 1; // the row with the names of the columns
      const f = top || c.length === 1 || /^(gross|total|net|take.?home|ctc|cost to company)/i.test(c[0]) ? "b" : "r";
      room(h);
      const y = doc.y;
      if (!c[0]) { doc.y = y + h; continue; }
      if (top) doc.rect(L, y, W, h).fill("#e8f6f2");
      else if (c.length > 1) doc.moveTo(L, y + h).lineTo(L + W, y + h).lineWidth(0.5).stroke("#e3e8f0");
      doc.y = y + 1; write(c[0], f, 10, c.length === 1 ? TEAL : top ? NAVY : INK, L + 8, c.length > 1 ? name : W - 16);
      c.slice(1).forEach((t, i) => { style(f, 10, top ? NAVY : INK, t).text(t, L + 8 + name + i * cw, y + 1, { width: cw, align: "right", lineBreak: false }); });
      doc.y = y + h;
    }
    gap(4);
  }

  const list = (title: string, body: string, mark: (i: number) => string) => {
    const all = body.split(/\r?\n/).map((t) => t.trim()).filter(Boolean);
    if (all.length) heading(title);
    all.forEach((t, i) => {
      room(style("r", 10.5, INK, t).heightOfString(t, { width: W - 20 }) + 4);
      const y = doc.y;
      style("r", 10.5, GREY, "").text(mark(i), L, y); doc.y = y;
      write(t, "r", 10.5, INK, L + 20, W - 20); gap(4);
    });
  };
  list("Your work", o.duties, () => "•");
  list("Terms and conditions", o.terms, (i) => `${i + 1}.`);

  heading("Acceptance");
  write(`Please accept this offer on or before ${day(o.accept_by)} by signing below and sending a copy in reply to our email. After that date the offer lapses.`, "r", 10.5, INK); gap(4);
  write("We look forward to working with you.", "r", 10.5, INK);
  room(130); gap(14);
  const y = doc.y, half = W / 2 - 14, R = L + W / 2 + 14;
  write("For EVGO Private Limited", "b", 10.5, INK, L, half);
  doc.y = y; write("Accepted by", "b", 10.5, INK, R, half);
  for (const x of [L, R]) doc.moveTo(x, y + 62).lineTo(x + half, y + 62).lineWidth(0.8).stroke("#94a3b8");
  doc.y = y + 67; write(`${o.signer}\n${o.signer_title}`, "r", 10.5, INK, L, half);
  doc.y = y + 67; write(`${a.full_name}\nDate:`, "r", 10.5, INK, R, half);
  return finish();
}

const day = (t: string) => new Date(t).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "long", year: "numeric" });
const applicantMail = (title: string, body: string, link: string, button: string) => `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#0f172a;max-width:560px">
<h2 style="color:#0b1f4d;margin:0 0 12px">${title}</h2>
${body}
<p><a href="${link}" style="display:inline-block;background:#12a08a;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:8px">${button}</a></p>
<p style="color:#4b5875;font-size:13px">This link is private and opens your application, so please do not forward it. If you did not apply to EVGO, you can ignore this email.</p>
<p style="color:#4b5875;font-size:13px">EVGO Private Limited, Vijayawada | www.evgo.earth</p></div>`;
// A letter typed as plain text, with an empty line between paragraphs
const letterHtml = (t: string) => `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#0f172a;max-width:560px">
${t.split(/\n\s*\n/).map((p) => `<p>${esc(p.trim()).replace(/\n/g, "<br>")}</p>`).join("\n")}
<p style="color:#4b5875;font-size:13px">EVGO Private Limited, Vijayawada | www.evgo.earth</p></div>`;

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

  const sender = Deno.env.get("GMAIL_USER")!;
  const to = Deno.env.get("CAREERS_TO") || Deno.env.get("ENQUIRY_TO") || "ukch@evgo.earth", from = `"EVGO Careers" <${sender}>`;
  const send = async (mail: Record<string, unknown>): Promise<string | null> => {
    try {
      const t = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: sender, pass: Deno.env.get("GMAIL_APP_PASSWORD")! } });
      await t.sendMail({ from, ...mail });
      return null;
    } catch (e) {
      const m = String((e as Error)?.message || e).slice(0, 300);
      console.error("email failed", m);
      return m;
    }
  };

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  // Requests from the private applications page. The row is read with the signed-in person's own access, so the
  // database rules decide who may (careers_viewers in supabase/careers-viewers.sql).
  const action = str(form.get("action"), 10);
  if (["pdf", "ask", "closed", "offerpdf", "offer"].includes(action)) {
    const mine = createClient(Deno.env.get("SUPABASE_URL")!, req.headers.get("apikey") || "", {
      auth: { persistSession: false }, global: { headers: { Authorization: req.headers.get("authorization") || "" } },
    });
    const got = await mine.from("job_applications")
      .select("id,created_at,updated_at,position,full_name,email,phone,city,experience,details,message,files,resume")
      .eq("id", Number(form.get("id")) || 0).maybeSingle();
    if (got.error || !got.data) return bad("You do not have access to this application.", 403);
    const a = got.data as Application;
    if (action === "ask") return await askApplicant(a);
    if (action === "closed") return await tellClosed(a, mine);
    if (action === "offerpdf" || action === "offer") return await offerJob(a, mine, action === "offer");
    try {
      const pdf = await makePdf(a, await photoFile(mine, photoPath(a)));
      return new Response(new Uint8Array(pdf), { headers: { ...cors, "Content-Type": "application/pdf" } });
    } catch (e) { console.error("pdf failed", e); return bad("The PDF could not be made. Please try again.", 500); }
  }

  function photoPath(a: Application) { return a.files.find((f) => f.kind === "Photo")?.path; }
  // deno-lint-ignore no-explicit-any
  async function photoFile(mine: any, path?: string): Promise<Uint8Array | undefined> {
    const file = path && (await mine.storage.from(BUCKET).download(path)).data;
    return file ? new Uint8Array(await file.arrayBuffer()) : undefined;
  }

  // Records a letter, then emails it. If the email fails the record goes too, so it can be sent again.
  // deno-lint-ignore no-explicit-any
  async function post(a: Application, mine: any, kind: "closed" | "offer", data: unknown, mail: (sentAt: string) => Promise<Record<string, unknown>>) {
    const who = await mine.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer /i, ""));
    const ins = await db.from("careers_letters").insert({ application_id: a.id, kind, email: a.email, data, by_email: who.data?.user?.email?.toLowerCase() || "" })
      .select("id,application_id,kind,email,data,sent_at").single();
    if (ins.error) {
      if (ins.error.code === "23505") return bad("This applicant has already been told that the role is closed.", 409);
      console.error(ins.error); return bad("The email could not be sent. Please try again.", 500);
    }
    let failed: string | null;
    try { failed = await send({ to: a.email, replyTo: to, ...await mail(ins.data.sent_at) }); } catch (e) { console.error("letter failed", e); failed = "letter"; }
    if (failed) {
      await db.from("careers_letters").delete().eq("id", ins.data.id);
      return bad("The email could not be sent. Please try again.", 502);
    }
    return json({ ok: true, letter: ins.data });
  }
  // Tells an applicant that the role is closed, in the words written on the page. {name} and {position} are filled in here.
  // deno-lint-ignore no-explicit-any
  async function tellClosed(a: Application, mine: any) {
    const message = str(form.get("message"), 3000).replace(/\r/g, "");
    if (message.length < 20) return bad("Please write the message.");
    const text = message.replaceAll("{name}", () => a.full_name).replaceAll("{position}", () => a.position);
    return await post(a, mine, "closed", { message }, () => Promise.resolve({
      subject: `Your EVGO job application #${a.id}`, html: letterHtml(text), text: `${text}\n\nEVGO Private Limited, Vijayawada | www.evgo.earth`,
    }));
  }

  // The offer letter: a draft to look at, a finished one to download (final), the copy that was sent (letter),
  // or a new one emailed to the applicant.
  // deno-lint-ignore no-explicit-any
  async function offerJob(a: Application, mine: any, sendIt: boolean) {
    let input: Record<string, unknown> = {}, sent: string | null = null;
    const letter = Number(form.get("letter")) || 0;
    if (letter && !sendIt) {
      const got = await mine.from("careers_letters").select("data,sent_at").eq("id", letter).eq("application_id", a.id).eq("kind", "offer").maybeSingle();
      if (got.error || !got.data) return bad("This letter was not found.", 404);
      input = got.data.data; sent = got.data.sent_at;
    } else try { input = JSON.parse(String(form.get("offer") || "{}")) || {}; } catch { return bad("Invalid request."); }
    const final = !sendIt && !sent && form.get("final") === "1";
    const o = readOffer(input, !sendIt && !sent && !final);
    if (typeof o === "string") return bad(o);
    // The letter keeps the name and contact details it was sent with, also if the applicant corrects them later
    const was = (sent ? input.person || {} : {}) as Partial<Application> & { photo?: string }, person = { ...a, ...was };
    // A letter that was sent without a photo stays without one. If its photo was replaced since, the new one is used.
    const photo = sent && !was.photo ? undefined : await photoFile(mine, was.photo) || await photoFile(mine, photoPath(a));
    if (!sendIt) {
      try {
        return new Response(new Uint8Array(await makeOffer(person, o, final ? new Date().toISOString() : sent, photo)), { headers: { ...cors, "Content-Type": "application/pdf" } });
      } catch (e) { console.error("offer pdf failed", e); return bad("The letter could not be made. Please try again.", 500); }
    }
    if (o.accept_by < new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)) return bad("The date to accept by has passed. Please choose a later date.");
    const earlier = await mine.from("careers_letters").select("id").eq("application_id", a.id).eq("kind", "offer").limit(1);
    if (earlier.error) { console.error(earlier.error); return bad("The offer could not be sent. Please try again.", 500); }
    const revised = earlier.data.length > 0;
    const text = `Dear ${a.full_name},

${revised ? `Here is a revised offer for the position of ${o.role} at EVGO. It replaces our earlier offer.` : `We are pleased to offer you the position of ${o.role} at EVGO.`} The offer letter, with your salary and the terms, is attached.

To accept, please sign the letter and send a copy in reply to this email on or before ${day(o.accept_by)}. If you have any questions, just reply.

Regards,
${o.signer}
${o.signer_title}`;
    const { full_name, city, phone, email } = a;
    return await post(a, mine, "offer", { ...o, person: { full_name, city, phone, email, photo: photo && photoPath(a) } }, async (sentAt) => ({
      bcc: to, subject: `${revised ? "Revised job offer" : "Job offer"} from EVGO: ${o.role}`, html: letterHtml(text),
      text: `${text}\n\nEVGO Private Limited, Vijayawada | www.evgo.earth`,
      attachments: [{ filename: offerName(a), content: await makeOffer(a, o, sentAt, photo), contentType: "application/pdf" }],
    }));
  }

  // Emails the applicant a new private link to add details that were not in the form when they applied.
  async function askApplicant(a: Application) {
    const labels = form.getAll("missing").map((m) => line(m, 80)).filter(Boolean).slice(0, 20);
    if (!labels.length) return bad("Nothing is missing in this application.");
    const now = await db.from("job_applications").select("edit_token_hash,edit_expires_at,edits,asked_at").eq("id", a.id).single();
    if (now.error) { console.error(now.error); return bad("Could not ask the applicant. Please try again.", 500); }
    const { edits, ...before } = now.data;
    if (edits >= MAX_EDITS) return bad("This application was changed too many times. Please call or email the applicant.");
    if (before.asked_at && Date.now() - Date.parse(before.asked_at) < 600_000) return bad("This applicant was asked a few minutes ago.");
    const link = newToken(), until = new Date(Date.now() + EDIT_DAYS * 86400_000).toISOString(), asked_at = new Date().toISOString();
    const up = await db.from("job_applications").update({ edit_token_hash: await hash(link), edit_expires_at: until, asked_at }).eq("id", a.id);
    if (up.error) { console.error(up.error); return bad("Could not ask the applicant. Please try again.", 500); }
    const url = `${PAGE}#edit=${link}`, ask = "We need a few more details for your job application.";
    const failed = await send({
      to: a.email, replyTo: to, subject: `Please add details to your EVGO job application #${a.id}`,
      html: applicantMail(ask, `<p>Thank you for applying to EVGO. For application <b>#${a.id}</b>, please add:</p>
<ul>${labels.map((l) => `<li><b>${esc(l)}</b></li>`).join("")}</ul>
<p>Use the button below, fill in the marked boxes and send it again. The rest is already filled in. It works until ${day(until)}.</p>`, url, "Add details"),
      text: `${ask}\n\nFor application #${a.id}, please add:\n${labels.map((l) => `- ${l}`).join("\n")}\n\nOpen this private link until ${day(until)}, fill in the marked boxes and send it again:\n${url}\n\nPlease do not forward this link. If you did not apply to EVGO, you can ignore this email.`,
    });
    if (failed) {
      await db.from("job_applications").update(before).eq("id", a.id); // the applicant's earlier link keeps working
      return bad("The email could not be sent. Please try again.", 502);
    }
    return json({ ok: true, asked_at });
  }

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
  if (action === "load") {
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
  // If the PDF cannot be made, the email still goes with everything in it.
  const pdf = await makePdf({
    ...row, id, files, created_at: old?.created_at ?? new Date().toISOString(), updated_at: old ? new Date().toISOString() : null, details, resume: cvNow,
  }, docs.find(isPhoto)?.bytes).catch((e) => { console.error("pdf failed", e); return null; });
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0f172a">
<h2 style="color:#0b1f4d;margin:0 0 12px">${esc(title)}</h2>${changed}
<div style="max-width:640px"><table cellpadding="0" style="margin:0 0 12px"><tr>
${docs.some(isPhoto) ? `<td style="padding-right:16px"><img src="cid:photo" width="96" height="96" alt="Photo of the applicant" style="border-radius:48px;display:block"></td>` : ""}
<td><div style="font-size:22px;font-weight:bold;color:#0b1f4d">${esc(name)}</div>
<div style="margin-top:4px">WhatsApp: <a href="https://wa.me/${phone.slice(1)}">${esc(phone)}</a><br>Email: <a href="mailto:${esc(email)}">${esc(email)}</a></div></td></tr></table>
${table(facts)}${cvHtml}${section("Application", table(after))}</div>
<p style="color:#4b5875">${pdf ? "The full application is attached as a PDF. " : ""}Reply to this email to answer ${esc(name)} directly.</p>
<p><a href="${VIEWER}#${id}">Open this and all other applications</a> (private page, needs your sign-in)</p>
<p style="color:#94a3b8;font-size:12px">Application #${id}. Open attachments with care: they were sent through a public form.</p></div>`;

  // The applicant's email has fixed wording only (nothing typed into the form), so the form
  // cannot be used to send someone else a message of the sender's choosing.
  const link = `${PAGE}#edit=${token}`;
  const until = day(expires);
  const did = old ? "We have updated your job application." : "Thank you for applying to EVGO. We have received your application.";
  const applicantHtml = applicantMail(did, `<p>Your application number is <b>#${id}</b>. We will contact you if your profile suits the position.</p>
<p><b>Need to correct something?</b> Use the button below to change your details or files. It works until ${until}.</p>`, link, "Edit my application");

  const [emailError, applicantError] = await Promise.all([
    send({
      to, replyTo: { name, address: email }, subject: `${old ? `UPDATED job application #${id}` : "Job application"}: ${position} | ${name}`, html,
      text: `${title}\n\n` + (old ? "Corrected by the applicant:\n" + changes.map(([k, a, z]) => `${k}: ${a || "(empty)"} -> ${z || "(removed)"}`).join("\n") + "\n\n" : "") +
        lines.map(([k, v]) => `${k}: ${v}`).join("\n") + `\n\nApplication #${id}\nAll applications (private page): ${VIEWER}#${id}`,
      attachments: [...(pdf ? [{ filename: pdfName({ id, ...row } as Application), content: pdf, contentType: "application/pdf" }] : []), ...docs.map((d) => ({ filename: d.name, content: Buffer.from(d.bytes), contentType: d.mime, ...(isPhoto(d) ? { cid: "photo" } : {}) }))],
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
