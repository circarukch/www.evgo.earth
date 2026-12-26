// Job applications: private page that lists every application sent from careers.html.
// Sign-in is a code sent by email. The database decides who may read (supabase/careers-viewers.sql);
// notes and stars are kept in their own tables (supabase/careers-notes.sql). The PDF is made by the Edge Function "careers".
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var cfg = window.EVGO_DOCS;
  // The sign-in lasts until the browser tab is closed, or 30 minutes without activity
  var sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storage: window.sessionStorage, storageKey: 'evgo-applications-auth' }
  });
  var IDLE_MS = 30 * 60e3, SEEN = 'evgo-applications-seen';
  var BUCKET = 'job-applications';
  var COLUMNS = 'id,created_at,updated_at,position,full_name,email,phone,city,experience,details,message,files,resume,asked_at';
  var NOTE = 'id,application_id,body,by_email,created_at,edited_at';
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var drafts = {}; // notes being written, by application, so that moving to another application does not lose them
  var apps = [], photos = {}, chosen = null; // chosen: what was tapped in Analytics, { text, ids }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function add(parent) { for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]); return parent; }
  function data(p) { return p.then(function (r) { if (r.error) throw r.error; return r.data; }); }
  function date(t, time) {
    var o = { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' };
    if (time) { o.hour = 'numeric'; o.minute = '2-digit'; }
    return new Date(t).toLocaleString('en-IN', o);
  }

  // ---------- Sign in ----------
  var email = '', me = '';
  function fail(msg) { $('login-err').textContent = msg; }
  function showLogin(msg) {
    apps = []; photos = {}; Object.keys(drafts).forEach(function (k) { delete drafts[k]; }); chosen = null; $('list').textContent = $('view').textContent = $('stats').textContent = '';
    $('app').hidden = true; $('login').hidden = false; $('f-email').hidden = false; $('f-code').hidden = true;
    fail(msg || ''); $('in-email').focus();
  }
  function signOut(msg) {
    sessionStorage.removeItem(SEEN);
    // "local" keeps the other sign-ins of this person, such as the pilots portal
    return sb.auth.signOut({ scope: 'local' }).catch(function () {}).then(function () { showLogin(msg); });
  }
  function busy(btn, text) {
    var was = btn.textContent;
    btn.disabled = true; btn.textContent = text;
    return function () { btn.disabled = false; btn.textContent = was; };
  }
  $('f-email').addEventListener('submit', function (e) {
    e.preventDefault(); fail('');
    email = $('in-email').value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Please enter a valid email.');
    var done = busy($('btn-send'), 'Sending…');
    sb.auth.signInWithOtp({ email: email, options: { shouldCreateUser: false } }).then(function (r) {
      // An unknown email gets the same answer as a known one
      if (r.error && !/signups? not allowed/i.test(r.error.message)) {
        return fail(/rate|seconds|security/i.test(r.error.message) ? 'Too many attempts. Please wait a minute and try again.' : 'Could not send the code. Please try again.');
      }
      $('sent-to').textContent = email; $('f-email').hidden = true; $('f-code').hidden = false; $('in-code').value = ''; $('in-code').focus();
    }).catch(function () { fail('Network problem. Please try again.'); }).then(done);
  });
  $('btn-back').addEventListener('click', function () { showLogin(); });
  $('f-code').addEventListener('submit', function (e) {
    e.preventDefault(); fail('');
    var code = $('in-code').value.replace(/\D/g, '');
    if (code.length < 6) return fail('Please enter the code from the email.');
    var done = busy($('btn-verify'), 'Checking…');
    sb.auth.verifyOtp({ email: email, token: code, type: 'email' }).then(function (r) {
      if (r.error || !r.data.session) return fail('That code is not right or has expired.');
      return start();
    }).catch(function () { fail('Network problem. Please try again.'); }).then(done);
  });
  $('btn-out').addEventListener('click', function () { signOut(); });

  // ---------- Sign out after 30 minutes without activity ----------
  function seen() { if (!$('app').hidden) sessionStorage.setItem(SEEN, Date.now()); }
  function idle() { return Date.now() - Number(sessionStorage.getItem(SEEN) || 0) > IDLE_MS; }
  function checkIdle() { if (!$('app').hidden && idle()) signOut('You were signed out after 30 minutes without activity.'); }
  ['pointerdown', 'keydown'].forEach(function (t) { document.addEventListener(t, function () { checkIdle(); seen(); }, true); });
  window.addEventListener('scroll', seen, { passive: true });
  setInterval(checkIdle, 15e3);

  // ---------- Load ----------
  function loadAll(table, columns, key) {
    // The database returns at most 1000 rows per request
    var out = [];
    function page(from) {
      return data(sb.from(table).select(columns).order(key, { ascending: false }).range(from, from + 999))
        .then(function (rows) { out = out.concat(rows); return rows.length === 1000 ? page(from + 1000) : out; });
    }
    return page(0);
  }
  function loadPhotos() {
    var paths = apps.map(photoPath).filter(Boolean);
    if (!paths.length) return Promise.resolve();
    return data(sb.storage.from(BUCKET).createSignedUrls(paths, IDLE_MS / 1000)).then(function (l) {
      l.forEach(function (x) { if (x.signedUrl) photos[x.path] = x.signedUrl; });
    }).catch(function () {}); // the list works without photos
  }
  function start() {
    return data(sb.auth.getSession()).then(function (d) { me = d.session.user.email.toLowerCase(); return data(sb.rpc('careers_can_view')); }).then(function (ok) {
      if (!ok) return signOut('This email does not have access to job applications.');
      return Promise.all([loadAll('job_applications', COLUMNS, 'id'), loadAll('careers_notes', NOTE, 'id'), loadAll('careers_ratings', 'application_id,stars', 'application_id'),
        loadAll('careers_offers', 'application_id,data,saved_at', 'saved_at'), loadAll('careers_letters', 'id,application_id,kind,email,data,sent_at', 'id')]).then(function (r) {
        apps = r[0];
        var by = {};
        apps.forEach(function (a) { by[a.id] = a; a.notes = []; a.stars = 0; a.offer = null; a.letters = []; });
        r[1].forEach(function (n) { if (by[n.application_id]) by[n.application_id].notes.push(n); }); // newest first
        r[2].forEach(function (s) { if (by[s.application_id]) by[s.application_id].stars = s.stars; });
        r[3].forEach(function (o) { if (by[o.application_id]) by[o.application_id].offer = o; });
        r[4].forEach(function (l) { if (by[l.application_id]) by[l.application_id].letters.push(l); }); // newest first
        return loadPhotos();
      }).then(function () {
        var pos = $('pos'), names = [];
        apps.forEach(function (a) { if (names.indexOf(a.position) < 0) names.push(a.position); });
        pos.textContent = '';
        [''].concat(names.sort()).forEach(function (n) { var o = el('option', '', n || 'All positions'); o.value = n; pos.appendChild(o); });
        $('login').hidden = true; $('app').hidden = false; seen();
        draw(); open();
      });
    }).catch(function (e) {
      showLogin(/careers_offers|careers_letters/i.test(e.message || '') ? 'One setup step is missing: run careers-offers.sql in Supabase.'
        : /careers_notes|careers_ratings/i.test(e.message || '') ? 'One setup step is missing: run careers-notes.sql in Supabase.'
        : /careers_can_view|schema cache/i.test(e.message || '') ? 'One setup step is missing: run careers-viewers.sql in Supabase.' : 'Could not load the applications. Please try again.');
    });
  }

  // fields: more [name, value] pairs for the Edge Function
  function call(action, a, fields) {
    var body = new FormData();
    body.append('action', action); body.append('id', a.id);
    (fields || []).forEach(function (f) { body.append(f[0], f[1]); });
    return data(sb.auth.getSession()).then(function (d) {
      return fetch(cfg.supabaseUrl + '/functions/v1/careers', { method: 'POST', headers: { apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + d.session.access_token }, body: body });
    });
  }

  // ---------- Missing details: questions added after someone applied (assets/careers-questions.js) ----------
  var DAY = 864e5;
  function missing(a) { return window.EVGOMissing(a.experience, a.details, a.resume); }
  function toAsk() { return apps.filter(function (a) { return missing(a).length && !(a.asked_at && Date.now() - Date.parse(a.asked_at) < 3 * DAY); }); }
  function ask(a) {
    return call('ask', a, missing(a).map(function (m) { return ['missing', m]; })).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.ok) { var x = new Error('ask'); x.say = j.error; throw x; }
      a.asked_at = j.asked_at;
    });
  }
  function askBox(a) {
    var need = missing(a);
    if (!need.length) return null;
    var box = el('div', 'ask'), btn = el('button', 'btn', a.asked_at ? 'Ask again' : 'Ask for missing details'), note = el('p', 'err');
    add(box, el('b', '', 'Missing: ' + need.join(', ')), el('p', '', a.asked_at
      ? 'Asked by email on ' + date(a.asked_at, true) + '. Waiting for the applicant.'
      : 'This emails ' + a.email + ' a private link to their application, with these boxes marked. The rest is already filled in.'), btn, note);
    btn.type = 'button';
    btn.addEventListener('click', function () {
      var done = busy(btn, 'Sending…');
      note.textContent = '';
      ask(a).then(function () { box.replaceWith(askBox(a)); draw(); }).catch(function (x) { done(); note.textContent = x.say || 'The email could not be sent. Please try again.'; });
    });
    return box;
  }
  // Asks everyone who lacks something and was not asked in the last 3 days, one email at a time, after a second tap
  var sure = false, sending = false;
  function drawAskAll() {
    var n = toAsk().length, all = apps.filter(function (a) { return missing(a).length; }).length;
    $('only-box').hidden = !all;
    if (!all) $('only').checked = false;
    $('only-text').textContent = 'Only with missing details (' + all + ')';
    if (sending) return;
    $('ask-all').hidden = !$('only').checked;
    $('ask-all-btn').hidden = !n;
    $('ask-all-text').textContent = !n ? 'Everyone with missing details was asked in the last 3 days.'
      : sure ? 'Send ' + n + (n === 1 ? ' email' : ' emails') + ' now? Tap once more to send.' : n + (n === 1 ? ' applicant has' : ' applicants have') + ' not been asked in the last 3 days.';
    $('ask-all-btn').textContent = sure ? 'Yes, send ' + n + (n === 1 ? ' email' : ' emails') : 'Ask all ' + n;
  }
  $('only').addEventListener('change', function () { sure = false; draw(); });
  $('ask-all-btn').addEventListener('click', function () {
    if (!sure) { sure = true; return drawAskAll(); }
    var list = toAsk(), sent = 0, failed = 0;
    sure = false; sending = true; $('ask-all-btn').disabled = true;
    list.reduce(function (p, a) {
      return p.then(function () {
        $('ask-all-text').textContent = 'Sending ' + (sent + failed + 1) + ' of ' + list.length + '… Please keep this page open.';
        seen();
        return ask(a).then(function () { sent++; }, function () { failed++; });
      });
    }, Promise.resolve()).then(function () {
      sending = false; $('ask-all-btn').disabled = false;
      draw(); open(true);
      $('ask-all-text').textContent = sent + (sent === 1 ? ' email' : ' emails') + ' sent.' + (failed ? ' ' + failed + ' could not be sent; try those again.' : '');
    });
  });

  // ---------- Stars and notes: only for EVGO, never sent to the applicant or printed in the PDF ----------
  function starText(n) { return '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(n); }
  function starBox(a) {
    var box = el('div', 'stars'), note = el('span', 'err'), row = el('span');
    row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Your rating');
    function paint() {
      row.childNodes.forEach(function (b, i) { b.textContent = i < a.stars ? '★' : '☆'; b.setAttribute('aria-pressed', String(i + 1 === a.stars)); });
      note.className = 'say'; note.textContent = a.stars ? '' : 'Not rated';
    }
    [1, 2, 3, 4, 5].forEach(function (n) {
      var b = el('button');
      b.type = 'button'; b.setAttribute('aria-label', n + (n === 1 ? ' star' : ' stars')); b.title = b.getAttribute('aria-label');
      b.addEventListener('click', function () {
        var was = a.stars, table = sb.from('careers_ratings');
        a.stars = n === was ? 0 : n; // the same star again removes the rating
        paint(); row.childNodes.forEach(function (x) { x.disabled = true; });
        data(a.stars ? table.upsert({ application_id: a.id, stars: n }) : table.delete().eq('application_id', a.id)).then(draw, function () {
          a.stars = was; paint(); note.className = 'err'; note.textContent = 'Not saved. Please try again.';
        }).then(function () { row.childNodes.forEach(function (x) { x.disabled = false; }); b.focus({ preventScroll: true }); });
      });
      add(row, b);
    });
    paint();
    return add(box, row, note);
  }
  function notesBox(a, btn) {
    var box = el('section', 'notes'), form = el('form'), text = el('textarea'), save = el('button', 'btn', 'Save note'), bad = el('p', 'err'), ul = el('ul');
    function paint() {
      btn.textContent = a.notes.length ? 'Notes (' + a.notes.length + ')' : 'Notes';
      ul.textContent = '';
      a.notes.forEach(function (n) { add(ul, item(n)); });
      draw();
    }
    function area(node, value) { node.value = value; node.rows = 3; node.maxLength = 4000; return node; }
    function link(t, run) { var b = el('button', 'link', t); b.type = 'button'; b.addEventListener('click', run); return b; }
    function item(n) {
      var li = el('li'), err = el('p', 'err'), when = date(n.created_at, true) + (n.edited_at ? ' · Edited ' + date(n.edited_at, true) : '') + (n.by_email !== me ? ' · ' + n.by_email : '');
      var acts = el('span', 'small'), sure = false;
      var del = link('Delete', function () {
        if (!sure) { sure = true; del.textContent = 'Tap again to delete'; return; }
        var done = busy(del, 'Deleting…');
        data(sb.from('careers_notes').delete().eq('id', n.id).select('id')).then(function (r) {
          if (!r.length) throw new Error('none');
          a.notes.splice(a.notes.indexOf(n), 1); paint();
        }).catch(function () { done(); err.textContent = 'Not deleted. Please try again.'; });
      });
      del.addEventListener('blur', function () { if (!del.disabled) { sure = false; del.textContent = 'Delete'; } });
      add(acts, link('Edit', function () {
        var t = area(el('textarea'), n.body), ok = el('button', 'btn', 'Save changes'), f = el('form');
        t.setAttribute('aria-label', 'Edit note');
        f.addEventListener('submit', function (e) {
          e.preventDefault();
          var body = t.value.trim();
          if (!body) return t.focus();
          var done = busy(ok, 'Saving…');
          data(sb.from('careers_notes').update({ body: body }).eq('id', n.id).select(NOTE).single()).then(function (r) { a.notes[a.notes.indexOf(n)] = r; paint(); })
            .catch(function () { done(); err.textContent = 'Not saved. Please try again.'; });
        });
        li.textContent = '';
        add(li, add(f, t, add(el('div', 'small'), ok, link('Cancel', function () { li.replaceWith(item(n)); }))), err);
        t.focus();
      }), del);
      return add(li, add(el('div', 'line'), el('small', '', when), acts), el('p', 'text', n.body), err);
    }
    area(text, drafts[a.id] || '');
    text.placeholder = 'What did you speak about?'; text.setAttribute('aria-label', 'New note');
    text.addEventListener('input', function () { if (text.value.trim()) drafts[a.id] = text.value; else delete drafts[a.id]; });
    form.addEventListener('submit', function (e) {
      e.preventDefault(); bad.textContent = '';
      var body = text.value.trim();
      if (!body) return text.focus();
      var done = busy(save, 'Saving…');
      text.readOnly = true;
      data(sb.from('careers_notes').insert({ application_id: a.id, body: body }).select(NOTE).single())
        .then(function (n) { a.notes.unshift(n); delete drafts[a.id]; text.value = ''; paint(); })
        .catch(function () { bad.textContent = 'Not saved. Your note is still here; please try again.'; })
        .then(function () { text.readOnly = false; done(); });
    });
    btn.type = 'button';
    btn.addEventListener('click', function () { box.hidden = false; text.focus({ preventScroll: true }); box.scrollIntoView({ block: 'nearest' }); });
    paint();
    box.hidden = !a.notes.length && !drafts[a.id];
    return add(box, el('h3', '', 'Notes'), add(form, text, add(el('div', 'line'), save, el('small', '', 'Applicants never see these.'))), bad, ul);
  }
  window.addEventListener('beforeunload', function (e) { if (Object.keys(drafts).length) e.preventDefault(); });

  // ---------- Role-closed emails and job offers (letters.js) ----------
  var letters = window.EVGOLetters({ el: el, add: add, data: data, busy: busy, date: date, call: call, seen: seen, save: saveFile, starText: starText, sb: sb, drafts: drafts, apps: function () { return apps; }, changed: function () { draw(); } });

  // ---------- List ----------
  function photoPath(a) { var f = a.files.filter(function (x) { return x.kind === 'Photo'; })[0]; return f && f.path; }
  function face(a) {
    var n = el('img', 'face'), url = photos[photoPath(a)];
    n.alt = ''; n.loading = 'lazy';
    if (url) n.src = url; else { n = el('span', 'face'); }
    return n;
  }
  function words(a) {
    var r = a.resume || {};
    return [a.id, a.full_name, a.phone, a.email, a.city, a.position, a.experience, a.message, (r.skills || []).join(' '), (r.languages || []).join(' '), r.certificates]
      .concat((r.work || []).map(function (w) { return w.role + ' ' + w.employer; }), (r.education || []).map(function (e) { return e.qualification + ' ' + e.subject + ' ' + e.institute; }))
      .concat(a.notes.map(function (n) { return n.body; })).join(' ').toLowerCase();
  }
  function draw() {
    var find = $('q').value.trim().toLowerCase().split(/\s+/), pos = $('pos').value, stars = $('stars').value, ul = $('list');
    var shown = apps.filter(function (a) {
      var w = words(a);
      return (!chosen || chosen.ids.indexOf(a.id) >= 0) && (!pos || a.position === pos) && (!stars || a.stars === Number(stars)) && (!$('only').checked || missing(a).length) && find.every(function (f) { return w.indexOf(f) >= 0; });
    });
    drawAskAll();
    $('chosen').hidden = !chosen;
    $('chosen').textContent = chosen ? chosen.text + '  ✕' : '';
    $('chosen').setAttribute('aria-label', chosen ? 'Stop showing only ' + chosen.text : '');
    ul.textContent = '';
    shown.forEach(function (a) {
      var link = el('a'), text = el('span');
      link.href = '#' + a.id;
      if (location.hash === '#' + a.id) link.setAttribute('aria-current', 'true');
      add(text, el('b', '', a.full_name), el('small', '', [a.position, a.city, a.experience].filter(Boolean).join(' · ')),
        el('small', '', '#' + a.id + ' · ' + date(a.created_at) + (a.updated_at ? ' · Corrected' : '')),
        a.stars || a.notes.length ? el('small', 'mark', [a.stars ? starText(a.stars) : '', a.notes.length ? a.notes.length + (a.notes.length === 1 ? ' note' : ' notes') : ''].filter(Boolean).join('  ')) : null,
        letters.status(a) ? el('small', 'told', letters.status(a)) : null,
        missing(a).length ? add(el('small'), el('em', '', a.asked_at ? 'Missing details · asked ' + date(a.asked_at) : 'Missing details')) : null);
      add(ul, add(el('li'), add(link, face(a), text)));
    });
    $('count').textContent = shown.length === apps.length ? apps.length + (apps.length === 1 ? ' application' : ' applications') : shown.length + ' of ' + apps.length + ' applications';
  }
  $('q').addEventListener('input', draw);
  $('pos').addEventListener('change', draw);
  $('stars').addEventListener('change', draw);
  $('chosen').addEventListener('click', function () { chosen = null; draw(); });
  // From Analytics: the list with only those applications. The browser's Back button returns to Analytics.
  function show(text, ids) {
    chosen = text ? { text: text, ids: ids } : null;
    $('q').value = $('pos').value = $('stars').value = ''; $('only').checked = sure = false;
    draw(); location.hash = '';
  }

  // ---------- One application ----------
  function month(d) { return /^\d{4}-\d\d$/.test(d) ? MONTHS[d.slice(5) - 1] + ' ' + d.slice(0, 4) : d; }
  function action(text, href, ghost) {
    var a = el('a', 'btn' + (ghost ? ' ghost' : ''), text);
    a.href = href;
    if (/^https/.test(href)) { a.target = '_blank'; a.rel = 'noopener'; }
    return a;
  }
  function openFile(f, note) {
    note.textContent = '';
    var w = window.open('', '_blank'); // opened now, or the browser would block it
    data(sb.storage.from(BUCKET).createSignedUrl(f.path, 120)).then(function (d) { if (w) w.location = d.signedUrl; else location.href = d.signedUrl; })
      .catch(function () { if (w) w.close(); note.textContent = 'The file could not be opened. Please try again.'; });
  }
  function saveFile(url, kind, a) {
    var link = el('a');
    link.href = url;
    link.download = ('EVGO-' + kind + '-' + a.id + '-' + a.full_name.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '')).replace(/-$/, '') + '.pdf';
    add(document.body, link); link.click(); link.remove();
  }
  function pdf(a, btn, note) {
    var done = busy(btn, 'Preparing PDF…');
    note.textContent = '';
    call('pdf', a).then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); }).then(function (b) {
      var url = URL.createObjectURL(b);
      saveFile(url, 'Application', a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 60e3);
    }).catch(function () { note.textContent = 'The PDF could not be made. Please try again.'; }).then(done);
  }
  function backLink() {
    var back = el('button', 'link back', '‹ All applications');
    back.type = 'button'; back.addEventListener('click', function () { location.hash = ''; });
    return back;
  }
  function open(stay) {
    var stats = location.hash === '#analytics';
    $('stats').hidden = !stats; $('main').hidden = stats;
    $(stats ? 'tab-stats' : 'tab-list').setAttribute('aria-current', 'page');
    $(stats ? 'tab-list' : 'tab-stats').removeAttribute('aria-current');
    if (stats) window.EVGOAnalytics($('stats'), apps, missing, show);
    var view = $('view'), a = apps.filter(function (x) { return '#' + x.id === location.hash; })[0];
    var closing = location.hash === '#close';
    document.body.classList.toggle('is-open', !!a || closing);
    document.querySelectorAll('#list a').forEach(function (l) {
      if (a && l.getAttribute('href') === '#' + a.id) l.setAttribute('aria-current', 'true'); else l.removeAttribute('aria-current');
    });
    view.textContent = '';
    if (closing) { add(view, backLink(), letters.closing()); if (!stay) window.scrollTo(0, 0); return; }
    if (!a) return add(view, el('p', 'empty', apps.length ? 'Choose an application to read it.' : 'Applications will appear here as people apply.'));

    var back = backLink();
    var head = el('div');
    add(head, el('h2', '', a.full_name), el('p', 'job', a.position),
      el('p', 'when', 'Application #' + a.id + ' · ' + date(a.created_at, true) + (a.updated_at ? ' · Corrected ' + date(a.updated_at, true) : '')), starBox(a));
    var get = el('button', 'btn', 'Download PDF'), note = el('p', 'err'), notes = el('button', 'btn ghost'), letter = letters.panel(a);
    get.type = 'button'; get.addEventListener('click', function () { pdf(a, get, note); });
    add(view, back, add(el('div', 'who'), face(a), head),
      add(el('div', 'acts'), get, notes, action('WhatsApp', 'https://wa.me/' + a.phone.replace(/\D/g, ''), true), action('Call', 'tel:' + a.phone, true), action('Email', 'mailto:' + a.email, true), letter.offer, letter.closed), note, letter.box, notesBox(a, notes), askBox(a));

    function section(title) { var s = el('section'); add(view, add(s, el('h3', '', title))); return s; }
    function text(title, t) { if (t) add(section(title), el('p', 'text', t)); }
    function facts(title, rows) {
      var dl = el('dl', 'facts');
      rows.forEach(function (r) { if (r[1]) add(dl, add(el('div'), el('dt', '', r[0]), el('dd', '', r[1]))); });
      add(section(title), dl);
    }
    var r = a.resume || {}, ticked = a.details.filter(function (d) { return d[0] === 'Applicant ticked'; });
    facts('Details', [['Mobile', a.phone], ['Email', a.email], ['City or town', a.city], ['Work experience', a.experience]]
      .concat(a.details.filter(function (d) { return ticked.indexOf(d) < 0; })));
    text('About', a.message);
    if ((r.work || []).length) {
      var w = section('Work');
      r.work.forEach(function (j) { add(w, add(el('div', 'item'), el('b', '', j.role + ', ' + j.employer), el('small', '', month(j.from) + ' to ' + month(j.to)), el('span', '', j.did))); });
    }
    if ((r.education || []).length) {
      var ed = section('Education');
      r.education.forEach(function (e) { add(ed, add(el('div', 'item'), el('b', '', e.qualification + (e.subject ? ', ' + e.subject : '')), el('small', '', e.institute + ' (' + e.year + ')'))); });
    }
    text('Skills', (r.skills || []).join(', ')); text('Languages', (r.languages || []).join(', ')); text('Certificates and licences', r.certificates);
    var box = el('div', 'files'), bad = el('p', 'err');
    a.files.forEach(function (f) {
      var b = el('button', 'btn ghost', f.kind === 'Photo' ? 'Photo' : f.name);
      b.type = 'button'; b.addEventListener('click', function () { openFile(f, bad); });
      add(box, b);
    });
    add(section('Files'), box, bad);
    text('Applicant ticked', ticked.map(function (d) { return d[1]; }).join('\n'));
    if (!stay) { view.focus({ preventScroll: true }); window.scrollTo(0, 0); }
  }
  window.addEventListener('hashchange', function () { if (!$('app').hidden) open(); });

  sb.auth.getSession().then(function (r) {
    if (!r.data || !r.data.session) return showLogin();
    return idle() ? signOut('You were signed out after 30 minutes without activity.') : start();
  }).catch(function () { showLogin(); });
})();
