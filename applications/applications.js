// Job applications: private page that lists every application sent from careers.html.
// Sign-in is a code sent by email. The database decides who may read (supabase/careers-viewers.sql);
// this page only shows what it returns. The PDF is made by the Edge Function "careers".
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
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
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
  var email = '';
  function fail(msg) { $('login-err').textContent = msg; }
  function showLogin(msg) {
    apps = []; photos = {}; chosen = null; $('list').textContent = $('view').textContent = $('stats').textContent = '';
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
  function loadAll() {
    // The database returns at most 1000 rows per request
    var out = [];
    function page(from) {
      return data(sb.from('job_applications').select(COLUMNS).order('id', { ascending: false }).range(from, from + 999))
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
    return data(sb.rpc('careers_can_view')).then(function (ok) {
      if (!ok) return signOut('This email does not have access to job applications.');
      return loadAll().then(function (rows) { apps = rows; return loadPhotos(); }).then(function () {
        var pos = $('pos'), names = [];
        apps.forEach(function (a) { if (names.indexOf(a.position) < 0) names.push(a.position); });
        pos.textContent = '';
        [''].concat(names.sort()).forEach(function (n) { var o = el('option', '', n || 'All positions'); o.value = n; pos.appendChild(o); });
        $('login').hidden = true; $('app').hidden = false; seen();
        draw(); open();
      });
    }).catch(function (e) {
      showLogin(/careers_can_view|schema cache/i.test(e.message || '') ? 'One setup step is missing: run careers-viewers.sql in Supabase.' : 'Could not load the applications. Please try again.');
    });
  }

  function call(action, a, more) {
    var body = new FormData();
    body.append('action', action); body.append('id', a.id);
    (more || []).forEach(function (m) { body.append('missing', m); });
    return data(sb.auth.getSession()).then(function (d) {
      return fetch(cfg.supabaseUrl + '/functions/v1/careers', { method: 'POST', headers: { apikey: cfg.supabaseAnonKey, Authorization: 'Bearer ' + d.session.access_token }, body: body });
    });
  }

  // ---------- Missing details: questions added after someone applied (assets/careers-questions.js) ----------
  var DAY = 864e5;
  function missing(a) { return window.EVGOMissing(a.experience, a.details, a.resume); }
  function toAsk() { return apps.filter(function (a) { return missing(a).length && !(a.asked_at && Date.now() - Date.parse(a.asked_at) < 3 * DAY); }); }
  function ask(a) {
    return call('ask', a, missing(a)).then(function (r) { return r.json(); }).then(function (j) {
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
      .join(' ').toLowerCase();
  }
  function draw() {
    var find = $('q').value.trim().toLowerCase().split(/\s+/), pos = $('pos').value, ul = $('list');
    var shown = apps.filter(function (a) {
      var w = words(a);
      return (!chosen || chosen.ids.indexOf(a.id) >= 0) && (!pos || a.position === pos) && (!$('only').checked || missing(a).length) && find.every(function (f) { return w.indexOf(f) >= 0; });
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
        missing(a).length ? add(el('small'), el('em', '', a.asked_at ? 'Missing details · asked ' + date(a.asked_at) : 'Missing details')) : null);
      add(ul, add(el('li'), add(link, face(a), text)));
    });
    $('count').textContent = shown.length === apps.length ? apps.length + (apps.length === 1 ? ' application' : ' applications') : shown.length + ' of ' + apps.length + ' applications';
  }
  $('q').addEventListener('input', draw);
  $('pos').addEventListener('change', draw);
  $('chosen').addEventListener('click', function () { chosen = null; draw(); });
  // From Analytics: the list with only those applications. The browser's Back button returns to Analytics.
  function show(text, ids) {
    chosen = text ? { text: text, ids: ids } : null;
    $('q').value = $('pos').value = ''; $('only').checked = sure = false;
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
  function pdf(a, btn, note) {
    var done = busy(btn, 'Preparing PDF…');
    note.textContent = '';
    call('pdf', a).then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); }).then(function (b) {
      var link = el('a');
      link.href = URL.createObjectURL(b);
      link.download = 'EVGO-Application-' + a.id + '-' + a.full_name.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '') + '.pdf';
      add(document.body, link); link.click(); link.remove();
      setTimeout(function () { URL.revokeObjectURL(link.href); }, 60e3);
    }).catch(function () { note.textContent = 'The PDF could not be made. Please try again.'; }).then(done);
  }
  function open(stay) {
    var stats = location.hash === '#analytics';
    $('stats').hidden = !stats; $('main').hidden = stats;
    $(stats ? 'tab-stats' : 'tab-list').setAttribute('aria-current', 'page');
    $(stats ? 'tab-list' : 'tab-stats').removeAttribute('aria-current');
    if (stats) window.EVGOAnalytics($('stats'), apps, missing, show);
    var view = $('view'), a = apps.filter(function (x) { return '#' + x.id === location.hash; })[0];
    document.body.classList.toggle('is-open', !!a);
    document.querySelectorAll('#list a').forEach(function (l) {
      if (a && l.getAttribute('href') === '#' + a.id) l.setAttribute('aria-current', 'true'); else l.removeAttribute('aria-current');
    });
    view.textContent = '';
    if (!a) return add(view, el('p', 'empty', apps.length ? 'Choose an application to read it.' : 'Applications will appear here as people apply.'));

    var back = el('button', 'link back', '‹ All applications');
    back.type = 'button'; back.addEventListener('click', function () { location.hash = ''; });
    var head = el('div');
    add(head, el('h2', '', a.full_name), el('p', 'job', a.position),
      el('p', 'when', 'Application #' + a.id + ' · ' + date(a.created_at, true) + (a.updated_at ? ' · Corrected ' + date(a.updated_at, true) : '')));
    var get = el('button', 'btn', 'Download PDF'), note = el('p', 'err');
    get.type = 'button'; get.addEventListener('click', function () { pdf(a, get, note); });
    add(view, back, add(el('div', 'who'), face(a), head),
      add(el('div', 'acts'), get, action('WhatsApp', 'https://wa.me/' + a.phone.replace(/\D/g, ''), true), action('Call', 'tel:' + a.phone, true), action('Email', 'mailto:' + a.email, true)), note, askBox(a));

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
