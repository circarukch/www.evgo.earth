// Pre-deploy safety check for www.evgo.earth (runs on every pull request and push to main).
// No dependencies: `node scripts/check-site.js [base-git-ref]`
//  1. Every .css file: braces, comments and strings are closed (an unclosed @media block once
//     left the whole desktop layout unstyled).
//  2. Every .js file and every inline <script> in .html: no syntax errors.
//  3. Version tags (?v=...): every page links the same version of a shared file, and when a
//     CSS/JS file changes (compared with base-git-ref), every page that links it gets a new tag,
//     so browsers don't keep using an old cached copy.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const SKIP = new Set(['.git', 'node_modules']);
const problems = [];

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const rel = (p) => path.relative(root, p).split(path.sep).join('/');
const files = walk(root);
const lineOf = (text, i) => text.slice(0, i).split('\n').length;

// 1. CSS structure
function checkCss(file) {
  const t = fs.readFileSync(file, 'utf8');
  const stack = [];
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '/' && t[i + 1] === '*') {
      const end = t.indexOf('*/', i + 2);
      if (end < 0) { problems.push(`${rel(file)}:${lineOf(t, i)} comment is never closed`); return; }
      i = end + 1;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < t.length && t[j] !== c && t[j] !== '\n') j += t[j] === '\\' ? 2 : 1;
      if (t[j] !== c) { problems.push(`${rel(file)}:${lineOf(t, i)} text in quotes is never closed`); return; }
      i = j;
    } else if (c === '{') stack.push(i);
    else if (c === '}') {
      if (!stack.length) { problems.push(`${rel(file)}:${lineOf(t, i)} extra "}" with no matching "{"`); return; }
      stack.pop();
    }
  }
  if (stack.length) problems.push(`${rel(file)}:${lineOf(t, stack[stack.length - 1])} "{" is never closed`);
}

// 2. JavaScript syntax (compiled, never run)
function checkJs(code, label) {
  try { new vm.Script(code, { filename: label }); }
  catch (e) { problems.push(`${label}: ${e.message}`); }
}

// 3. Version tags
const htmlFiles = files.filter((f) => f.endsWith('.html'));
const refRe = /(?:href|src)="([^"#:]+?\.(?:css|js))(?:\?v=([^"]*))?"/g;
function refsIn(html, htmlFile) {
  const out = [];
  let m;
  while ((m = refRe.exec(html))) {
    const target = rel(path.resolve(path.dirname(htmlFile), m[1].replace(/^\//, root + '/')));
    out.push({ target, v: m[2] || null });
  }
  return out;
}

for (const f of files) {
  if (f.endsWith('.css')) checkCss(f);
  else if (f.endsWith('.js') && !f.endsWith('.min.js')) checkJs(fs.readFileSync(f, 'utf8'), rel(f));
}
const versions = {}; // target -> { version: [pages] }
for (const f of htmlFiles) {
  const html = fs.readFileSync(f, 'utf8');
  const scriptRe = /<script(?![^>]*\bsrc=)(?![^>]*type="application\/ld\+json")[^>]*>([\s\S]*?)<\/script>/g;
  let m, n = 0;
  while ((m = scriptRe.exec(html))) { n++; checkJs(m[1], `${rel(f)} (inline script ${n}, line ${lineOf(html, m.index)})`); }
  const ld = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g;
  while ((m = ld.exec(html))) { try { JSON.parse(m[1]); } catch (e) { problems.push(`${rel(f)}: structured data (ld+json) is not valid JSON: ${e.message}`); } }
  for (const r of refsIn(html, f)) {
    if (!fs.existsSync(path.join(root, r.target))) { problems.push(`${rel(f)} links ${r.target}, which does not exist`); continue; }
    if (!r.v) continue;
    ((versions[r.target] = versions[r.target] || {})[r.v] = versions[r.target][r.v] || []).push(rel(f));
  }
}
for (const [target, vs] of Object.entries(versions)) {
  if (Object.keys(vs).length > 1) {
    problems.push(`${target} is linked with different version tags: ` +
      Object.entries(vs).map(([v, pages]) => `?v=${v} in ${pages.join(', ')}`).join('; ') + '. Use one tag everywhere.');
  }
}

const base = process.argv[2];
if (base) {
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' });
  const changed = git('diff', '--name-only', `${base}...HEAD`).split('\n').filter(Boolean);
  for (const target of changed.filter((c) => /\.(css|js)$/.test(c) && versions[c])) {
    for (const page of htmlFiles.map(rel)) {
      let before;
      try { before = git('show', `${base}:${page}`); } catch (e) { continue; }
      const old = refsIn(before, path.join(root, page)).find((r) => r.target === target);
      const now = refsIn(fs.readFileSync(path.join(root, page), 'utf8'), path.join(root, page)).find((r) => r.target === target);
      if (old && now && old.v && old.v === now.v) {
        problems.push(`${target} changed but ${page} still links ?v=${now.v}. Bump the version tag so browsers load the new copy.`);
      }
    }
  }
}

if (problems.length) {
  console.error('Site check found ' + problems.length + ' problem(s):\n- ' + problems.join('\n- '));
  process.exit(1);
}
console.log(`Site check passed: ${files.filter((f) => f.endsWith('.css')).length} stylesheets, ` +
  `${files.filter((f) => f.endsWith('.js')).length} scripts, ${htmlFiles.length} pages.`);
