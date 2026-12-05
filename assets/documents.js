(function () {
  'use strict';
  var cfg = window.EVGO_DOCS || {};
  var $ = function (id) { return document.getElementById(id); };
  $('year').textContent = new Date().getFullYear();

  var steps = { details: $('step-details'), code: $('step-code'), files: $('step-files') };
  function show(name) {
    Object.keys(steps).forEach(function (k) { steps[k].hidden = k !== name; });
    var first = steps[name].querySelector('input, button');
    if (first && name !== 'files') first.focus({ preventScroll: true });
  }
  function err(id, msg) { $(id).textContent = msg || ''; }
  function busy(btn, on, label) {
    btn.disabled = on;
    if (on) { btn.dataset.label = btn.textContent; btn.textContent = label || 'Please wait…'; }
    else if (btn.dataset.label) { btn.textContent = btn.dataset.label; }
  }

  var demo = /[?&]demo=1/.test(location.search) && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var sb = null;
  if (cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase) {
    sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
    });
  } else if (demo) {
    sb = demoClient();
  } else {
    Object.keys(steps).forEach(function (k) { steps[k].hidden = true; });
    $('not-ready').hidden = false;
    return;
  }
  var bucket = cfg.bucket || 'documents';
  var pending = null; // details captured before verification

  // Country code picker (defaults to India). Searchable by country name, ISO code or dialling code.
  // Flag emoji are shown only where the system can draw them (Windows cannot), otherwise a code badge.
  var flagOK = (function () {
    try {
      var c = document.createElement('canvas'); c.width = c.height = 16;
      var x = c.getContext('2d'); if (!x) return false;
      x.textBaseline = 'top'; x.font = '16px sans-serif';
      x.fillText('🇮🇳', 0, 0); // India flag
      var d = x.getImageData(0, 0, 16, 16).data;
      for (var i = 0; i < d.length; i += 4) {          // a real flag has colour, letters are grey/black
        if (d[i + 3] && (Math.abs(d[i] - d[i + 1]) > 30 || Math.abs(d[i + 1] - d[i + 2]) > 30)) return true;
      }
      return false;
    } catch (e) { return false; }
  })();
  function flagEmoji(iso) { return iso.replace(/./g, function (c) { return String.fromCodePoint(127397 + c.charCodeAt(0)); }); }
  function flagEl(iso) {
    var s = document.createElement('span');
    if (flagOK) { s.className = 'cc-flag'; s.textContent = flagEmoji(iso); }
    else { s.className = 'cc-iso'; s.textContent = iso; }
    s.setAttribute('aria-hidden', 'true');
    return s;
  }
  var COUNTRIES = (window.EVGO_COUNTRIES || [{ iso: 'IN', name: 'India', dial: '91' }])
    .slice().sort(function (a, b) { return a.name.localeCompare(b.name); });
  var byIso = {}; COUNTRIES.forEach(function (c) { byIso[c.iso] = c; });
  var POPULAR = ['IN', 'AE', 'SA', 'QA', 'OM', 'KW', 'BH', 'SG', 'MY', 'US', 'GB', 'CA', 'AU', 'DE'].filter(function (i) { return byIso[i]; });
  // When a pasted +code is shared by several countries, pick the likeliest one.
  var MAIN_FOR_DIAL = { '1': 'US', '7': 'RU', '44': 'GB', '39': 'IT', '61': 'AU', '47': 'NO', '358': 'FI', '262': 'RE', '590': 'GP', '599': 'CW' };
  var country = byIso.IN || COUNTRIES[0];
  var ccBtn = $('cc-btn'), ccPanel = $('cc-panel'), ccSearch = $('cc-search'), ccList = $('cc-list');
  var touch = window.matchMedia && window.matchMedia('(hover: none)').matches;
  var backdrop = null, activeIdx = -1, optEls = [];

  function ccDial() { return country.dial; }
  function setCountry(c, silent) {
    country = c;
    var f = $('cc-flag'); f.replaceWith(flagEl(c.iso)); ccBtn.firstElementChild.id = 'cc-flag';
    $('cc-dial').textContent = '+' + c.dial;
    ccBtn.setAttribute('aria-label', 'Country code: ' + c.name + ' +' + c.dial + '. Change');
    $('f-phone').placeholder = c.iso === 'IN' ? '98765 43210' : 'Mobile number';
    if (!silent) try { localStorage.setItem('evgoDocsCC', c.iso); } catch (x) {}
  }
  try { var saved = localStorage.getItem('evgoDocsCC'); if (saved && byIso[saved]) country = byIso[saved]; } catch (x) {}
  setCountry(country, true);

  function norm(t) { return String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function matches(c, q) {
    if (!q) return true;
    var digits = q.replace(/^\+|\D/g, '');
    if (/^\+?\d+$/.test(q)) return c.dial.indexOf(digits) === 0;
    var n = norm(c.name), qq = norm(q);
    if (qq.length <= 3 && c.iso.toLowerCase() === qq) return true;
    return n.indexOf(qq) === 0 || n.indexOf(' ' + qq) !== -1 || (qq.length > 2 && n.indexOf(qq) !== -1) ||
      (qq === 'uae' && c.iso === 'AE') || (qq === 'uk' && c.iso === 'GB') || (qq === 'usa' && c.iso === 'US');
  }
  function option(c) {
    var li = document.createElement('li');
    li.className = 'cc-opt'; li.setAttribute('role', 'option'); li.id = 'cc-o-' + c.iso + '-' + optEls.length;
    li.setAttribute('aria-selected', c.iso === country.iso ? 'true' : 'false');
    li.appendChild(flagEl(c.iso));
    var n = document.createElement('span'); n.className = 'cc-name'; n.textContent = c.name; li.appendChild(n);
    var d = document.createElement('span'); d.className = 'cc-code'; d.textContent = '+' + c.dial; li.appendChild(d);
    li.addEventListener('click', function () { pick(c); });
    li.addEventListener('mousemove', function () { activate(optEls.indexOf(li), false); });
    optEls.push(li); li._c = c;
    return li;
  }
  function group(label) { var g = document.createElement('li'); g.className = 'cc-group'; g.setAttribute('role', 'presentation'); g.textContent = label; return g; }
  function render() {
    var q = ccSearch.value.trim();
    ccList.textContent = ''; optEls = [];
    if (!q) {
      ccList.appendChild(group('Popular'));
      POPULAR.forEach(function (i) { ccList.appendChild(option(byIso[i])); });
      ccList.appendChild(group('All countries'));
      COUNTRIES.forEach(function (c) { ccList.appendChild(option(c)); });
    } else {
      var hits = COUNTRIES.filter(function (c) { return matches(c, q); });
      if (/^\+?\d+$/.test(q)) {               // exact code first, e.g. "1" → United States before +1xxx
        var dg = q.replace(/\D/g, '');
        hits.sort(function (a, b) { return (a.dial === dg ? 0 : 1) - (b.dial === dg ? 0 : 1) || a.dial.length - b.dial.length || ((MAIN_FOR_DIAL[a.dial] === a.iso) ? -1 : (MAIN_FOR_DIAL[b.dial] === b.iso) ? 1 : 0); });
      } else {
        var nq = norm(q);
        hits.sort(function (a, b) { return (norm(a.name).indexOf(nq) === 0 ? 0 : 1) - (norm(b.name).indexOf(nq) === 0 ? 0 : 1); });
      }
      hits.forEach(function (c) { ccList.appendChild(option(c)); });
      if (!hits.length) { var e = document.createElement('li'); e.className = 'cc-empty'; e.textContent = 'No country found. Try the name or the code, like 971.'; ccList.appendChild(e); }
    }
    var sel = -1;
    for (var i = 0; i < optEls.length; i++) if (optEls[i]._c.iso === country.iso) { sel = i; break; }
    activate(q ? 0 : sel, true);
  }
  function activate(i, scroll) {
    if (activeIdx >= 0 && optEls[activeIdx]) optEls[activeIdx].classList.remove('is-active');
    activeIdx = i;
    var el = optEls[i];
    if (el) {
      el.classList.add('is-active'); ccSearch.setAttribute('aria-activedescendant', el.id);
      if (scroll) el.scrollIntoView({ block: 'nearest' });
    } else ccSearch.removeAttribute('aria-activedescendant');
  }
  function fitViewport() {           // keep the phone sheet above the on-screen keyboard
    var vv = window.visualViewport;
    if (!vv || window.innerWidth > 600) { ccPanel.style.bottom = ''; ccPanel.style.maxHeight = ''; return; }
    var kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    ccPanel.style.bottom = kb + 'px';
    ccPanel.style.maxHeight = Math.min(vv.height * 0.85, 560) + 'px';
  }
  function openCC() {
    if (!ccPanel.hidden) return;
    ccSearch.value = ''; render();
    ccPanel.hidden = false; ccBtn.setAttribute('aria-expanded', 'true');
    if (window.innerWidth <= 600) {
      backdrop = document.createElement('div'); backdrop.className = 'cc-backdrop';
      backdrop.addEventListener('click', function () { closeCC(true); });
      document.body.appendChild(backdrop);
      document.body.style.overflow = 'hidden';
    }
    fitViewport();
    var sel = optEls[activeIdx]; if (sel) sel.scrollIntoView({ block: 'center' });
    if (!touch) ccSearch.focus({ preventScroll: true });   // on phones, don't pop the keyboard until they tap search
  }
  function closeCC(focusBtn) {
    if (ccPanel.hidden) return;
    ccPanel.hidden = true; ccBtn.setAttribute('aria-expanded', 'false');
    if (backdrop) { backdrop.remove(); backdrop = null; }
    document.body.style.overflow = '';
    if (focusBtn) ccBtn.focus({ preventScroll: true });
  }
  function pick(c) {
    setCountry(c); closeCC(false);
    $('f-phone').focus({ preventScroll: true });
  }
  ccBtn.addEventListener('click', function () { if (ccPanel.hidden) openCC(); else closeCC(true); });
  ccBtn.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); openCC(); }
  });
  $('cc-close').addEventListener('click', function () { closeCC(true); });
  ccSearch.addEventListener('input', render);
  ccSearch.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); activate(Math.min(optEls.length - 1, activeIdx + 1), true); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); activate(Math.max(0, activeIdx - 1), true); }
    else if (e.key === 'Enter') { e.preventDefault(); if (optEls[activeIdx]) pick(optEls[activeIdx]._c); }
    else if (e.key === 'Escape') { e.preventDefault(); closeCC(true); }
    else if (e.key === 'Tab') closeCC(false);
  });
  document.addEventListener('mousedown', function (e) {
    if (!ccPanel.hidden && !ccPanel.contains(e.target) && !ccBtn.contains(e.target)) closeCC(false);
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !ccPanel.hidden) closeCC(true); });
  if (window.visualViewport) { window.visualViewport.addEventListener('resize', fitViewport); window.visualViewport.addEventListener('scroll', fitViewport); }
  window.addEventListener('resize', function () { if (!ccPanel.hidden) { fitViewport(); } });

  // Typing or pasting a number that starts with + (or 00) switches the country automatically.
  function detectFromNumber() {
    var inp = $('f-phone'), v = inp.value.trim();
    var m = /^(\+|00)\s*([\d\s().-]+)$/.exec(v);
    if (!m) return;
    var d = m[2].replace(/\D/g, '');
    if (d.length < 8) return;              // wait until the whole number is there
    for (var len = 3; len >= 1; len--) {
      var dial = d.slice(0, len);
      var cands = COUNTRIES.filter(function (c) { return c.dial === dial; });
      if (!cands.length) continue;
      var c = cands.filter(function (x) { return x.iso === country.iso; })[0] ||
        byIso[MAIN_FOR_DIAL[dial]] || cands[0];
      setCountry(c);
      inp.value = d.slice(len);
      var hint = $('cc-hint');
      hint.textContent = 'Country set to ' + c.name + ' (+' + c.dial + ') from the number.';
      hint.classList.add('is-ok');
      return;
    }
  }
  $('f-phone').addEventListener('input', detectFromNumber);
  $('f-phone').addEventListener('blur', detectFromNumber);

  // Returns the number in international format (+<code><number>) or null.
  // The mobile number is not OTP-verified, so the check is deliberately lenient:
  // keep only digits, drop a repeated country code or trunk 0, accept 6 to 15 digits.
  function cleanPhone(v) {
    var d = String(v || '')
      .replace(/[٠-٩۰-۹०-९０-９]/g, function (ch) { // non-Latin digits
        var c = ch.charCodeAt(0);
        return String(c - (c >= 0xFF10 ? 0xFF10 : c >= 0x0966 ? 0x0966 : c >= 0x06F0 ? 0x06F0 : 0x0660));
      })
      .replace(/\D/g, '');
    var dial = ccDial();
    if (d.indexOf('00' + dial) === 0) d = d.slice(2 + dial.length);            // 0091…
    else if (d.length >= 11 && d.indexOf(dial) === 0 && d.length - dial.length >= 7) d = d.slice(dial.length); // 91… pasted with code
    d = d.replace(/^0+/, '');                                                    // trunk 0
    return (d.length >= 6 && d.length + dial.length <= 15) ? '+' + dial + d : null;
  }

  // Step 1: send code
  steps.details.addEventListener('submit', function (e) {
    e.preventDefault();
    err('err-details');
    var name = $('f-name').value.trim();
    var email = $('f-email').value.trim().toLowerCase();
    var phone = cleanPhone($('f-phone').value);
    var company = $('f-company').value.trim();
    if (name.length < 2) return err('err-details', 'Please enter your full name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return err('err-details', 'Please enter a valid email address.');
    if (!phone) return err('err-details', 'Please check your mobile number.');
    if (!$('f-consent').checked) return err('err-details', 'Please tick the box to continue.');
    pending = { full_name: name, email: email, phone: phone, company: company || null };
    try { sessionStorage.setItem('evgoDocsPending', JSON.stringify(pending)); } catch (x) {}
    sendCode($('btn-send'), 'err-details', function () {
      $('sent-to').textContent = email;
      $('f-code').value = '';
      show('code');
    });
  });

  var resendTimer = null;
  function startResendCountdown() {
    var left = 60, btn = $('btn-resend');
    btn.disabled = true;
    clearInterval(resendTimer);
    btn.textContent = 'Resend code in ' + left + 's';
    resendTimer = setInterval(function () {
      left -= 1;
      if (left <= 0) { clearInterval(resendTimer); btn.disabled = false; btn.textContent = 'Resend code'; }
      else btn.textContent = 'Resend code in ' + left + 's';
    }, 1000);
  }

  function sendCode(btn, errId, done) {
    busy(btn, true, 'Sending code…');
    sb.auth.signInWithOtp({
      email: pending.email,
      options: { shouldCreateUser: true, data: { full_name: pending.full_name, phone: pending.phone } }
    }).then(function (res) {
      busy(btn, false);
      if (res.error) {
        var m = /rate|security purposes|seconds/i.test(res.error.message)
          ? 'Too many attempts. Please wait a minute and try again.'
          : (res.error.status >= 500
            ? 'We could not send the code right now. Please try again in a few minutes, or write to ukch@evgo.earth.'
            : 'We could not send the code. Please check the email address and try again.');
        return err(errId, m);
      }
      startResendCountdown();
      done && done();
    }, function () { busy(btn, false); err(errId, 'Network problem. Please try again.'); });
  }

  // Step 2: verify
  steps.code.addEventListener('submit', function (e) {
    e.preventDefault();
    err('err-code');
    var token = $('f-code').value.replace(/\D/g, '');
    if (token.length < 6) return err('err-code', 'Please enter the code from the email.');
    var btn = $('btn-verify');
    busy(btn, true, 'Verifying…');
    sb.auth.verifyOtp({ email: pending.email, token: token, type: 'email' }).then(function (res) {
      busy(btn, false);
      if (res.error || !res.data || !res.data.session) {
        return err('err-code', 'That code is not right or has expired. Please try again or resend.');
      }
      saveVisitor(res.data.session.user).then(function () { loadFiles(res.data.session.user); });
    }, function () { busy(btn, false); err('err-code', 'Network problem. Please try again.'); });
  });
  $('f-code').addEventListener('input', function () { this.value = this.value.replace(/\D/g, ''); });
  $('btn-resend').addEventListener('click', function () { err('err-code'); sendCode(this, 'err-code'); });
  $('btn-back').addEventListener('click', function () { err('err-code'); show('details'); });

  function saveVisitor(user) {
    var p = pending;
    if (!p) { try { p = JSON.parse(sessionStorage.getItem('evgoDocsPending')); } catch (x) {} }
    var row = {
      user_id: user.id,
      email: user.email,
      full_name: (p && p.full_name) || (user.user_metadata && user.user_metadata.full_name) || null,
      phone: (p && p.phone) || (user.user_metadata && user.user_metadata.phone) || null,
      company: (p && p.company) || null,
      last_seen: new Date().toISOString()
    };
    return sb.from('document_visitors').upsert(row, { onConflict: 'user_id' })
      .then(function () {}, function () {});
  }

  // Step 3: list and download
  function prettyName(n) {
    return n.replace(/\.[a-z0-9]+$/i, '').replace(/^\d+[-_ ]+/, '').replace(/[-_]+/g, ' ');
  }
  function ext(n) { var m = /\.([a-z0-9]+)$/i.exec(n); return m ? m[1].toUpperCase() : 'FILE'; }
  function size(b) {
    if (!b) return '';
    return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
  }

  function fmtDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return 'Uploaded ' + d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  var currentUser = null;
  function selectedBoxes() { return Array.prototype.slice.call(document.querySelectorAll('.file-check:checked')); }
  function refreshSelection() {
    var all = document.querySelectorAll('.file-check');
    var n = selectedBoxes().length;
    var btn = $('btn-download');
    btn.disabled = n === 0;
    btn.textContent = n === 0 ? 'Select files to download' : 'Download ' + n + ' file' + (n > 1 ? 's' : '');
    var sa = $('select-all');
    sa.checked = all.length > 0 && n === all.length;
    sa.indeterminate = n > 0 && n < all.length;
    Array.prototype.forEach.call(all, function (c) { c.closest('.file-row').classList.toggle('is-selected', c.checked); });
  }

  function loadFiles(user) {
    currentUser = user;
    show('files');
    var nm = user.user_metadata && user.user_metadata.full_name;
    $('hello').textContent = 'Signed in as ' + (nm ? nm + ' (' + user.email + ')' : user.email) + '.';
    var list = $('file-list');
    list.innerHTML = '<li class="file-empty">Loading documents…</li>';
    $('file-actions').hidden = true; $('btn-download').hidden = true;
    err('err-files');
    sb.storage.from(bucket).list('', { limit: 100, sortBy: { column: 'created_at', order: 'desc' } }).then(function (res) {
      if (res.error) { list.innerHTML = ''; return err('err-files', 'Could not load documents. Please refresh the page.'); }
      var files = (res.data || []).filter(function (f) { return f.id && f.name.charAt(0) !== '.'; });
      files.sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); });
      list.innerHTML = '';
      if (!files.length) { list.innerHTML = '<li class="file-empty">Documents will appear here shortly.</li>'; return; }
      files.forEach(function (f, i) {
        var li = document.createElement('li');
        li.className = 'file-row';
        var label = document.createElement('label');
        label.className = 'file-label';
        var cb = document.createElement('input');
        cb.type = 'checkbox'; cb.className = 'file-check'; cb.value = f.name; cb.id = 'file-' + i;
        cb.addEventListener('change', refreshSelection);
        var badge = document.createElement('span');
        badge.className = 'file-badge'; badge.textContent = ext(f.name);
        var info = document.createElement('span');
        info.className = 'file-info';
        var t = document.createElement('strong'); t.textContent = prettyName(f.name);
        var s = document.createElement('span');
        s.textContent = [ext(f.name), size(f.metadata && f.metadata.size), fmtDate(f.created_at)].filter(Boolean).join(' · ');
        info.appendChild(t); info.appendChild(s);
        label.appendChild(cb); label.appendChild(badge); label.appendChild(info);
        li.appendChild(label);
        list.appendChild(li);
      });
      $('file-actions').hidden = false; $('btn-download').hidden = false;
      refreshSelection();
    });
  }

  $('select-all').addEventListener('change', function () {
    var on = this.checked;
    Array.prototype.forEach.call(document.querySelectorAll('.file-check'), function (c) { c.checked = on; });
    refreshSelection();
  });

  $('btn-download').addEventListener('click', function () {
    var names = selectedBoxes().map(function (c) { return c.value; });
    if (!names.length) return;
    var btn = this;
    err('err-files');
    busy(btn, true, 'Preparing ' + names.length + ' file' + (names.length > 1 ? 's' : '') + '…');
    var i = 0, failed = 0;
    (function next() {
      if (i >= names.length) {
        busy(btn, false); refreshSelection();
        if (failed) err('err-files', failed + ' file' + (failed > 1 ? 's' : '') + ' could not be prepared. Please try again.');
        return;
      }
      var name = names[i++];
      sb.storage.from(bucket).createSignedUrl(name, 120, { download: name }).then(function (res) {
        if (res.error || !res.data) { failed++; return setTimeout(next, 100); }
        sb.from('document_downloads').insert({ user_id: currentUser.id, file_name: name }).then(function () {}, function () {});
        var a = document.createElement('a');
        a.href = res.data.signedUrl; a.rel = 'noopener';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(next, 900); // space downloads so browsers accept each one
      }, function () { failed++; setTimeout(next, 100); });
    })();
  });

  $('btn-signout').addEventListener('click', function () {
    sb.auth.signOut().then(function () {
      try { sessionStorage.removeItem('evgoDocsPending'); } catch (x) {}
      show('details');
    });
  });

  // Returning visitor with a saved session goes straight to the list.
  sb.auth.getSession().then(function (res) {
    var s = res.data && res.data.session;
    if (s) { saveVisitor(s.user); loadFiles(s.user); }
  });

  // Local preview only: a fake backend so the flow can be clicked through.
  function demoClient() {
    var user = null;
    var ok = function (data) { return Promise.resolve({ data: data, error: null }); };
    return {
      auth: {
        signInWithOtp: function (o) { user = { id: 'demo', email: o.email, user_metadata: o.options.data }; return ok({}); },
        verifyOtp: function (o) { return o.token === '000000' ? Promise.resolve({ data: null, error: { message: 'bad' } }) : ok({ session: { user: user } }); },
        getSession: function () { return ok({ session: /files/.test(location.hash) ? { user: { id: 'demo', email: 'you@example.com', user_metadata: { full_name: 'Your Name' } } } : null }); },
        signOut: function () { return ok({}); }
      },
      from: function () { return { upsert: function () { return ok({}); }, insert: function () { return ok({}); } }; },
      storage: { from: function () { return {
        list: function () { return ok([
          { id: 1, name: '01-EVGO-Company-Presentation.pdf', created_at: '2026-11-29T03:00:00Z', metadata: { size: 6815744 } },
          { id: 2, name: '02-EVGO-Financial-Summary-FY26.pdf', created_at: '2026-11-28T10:00:00Z', metadata: { size: 1258291 } },
          { id: 3, name: '03-EVGO-Financial-Model.xlsx', created_at: '2026-11-20T10:00:00Z', metadata: { size: 442368 } },
          { id: 4, name: '04-EVGO-Company-Profile.pdf', created_at: '2026-11-15T10:00:00Z', metadata: { size: 2202009 } }
        ]); },
        createSignedUrl: function () { return ok({ signedUrl: '#' }); }
      }; } }
    };
  }
})();
