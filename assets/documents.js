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

  // Country code picker (defaults to India)
  function flag(iso) { return iso.replace(/./g, function (c) { return String.fromCodePoint(127397 + c.charCodeAt(0)); }); }
  var cc = $('f-cc');
  (window.EVGO_COUNTRIES || [{ iso: 'IN', name: 'India', dial: '91' }])
    .slice().sort(function (a, b) { return a.name.localeCompare(b.name); })
    .forEach(function (c) {
      var o = document.createElement('option');
      o.value = c.iso; o.dataset.dial = c.dial;
      o.textContent = flag(c.iso) + ' ' + c.name + ' (+' + c.dial + ')';
      if (c.iso === 'IN') o.selected = true;
      cc.appendChild(o);
    });
  function ccDial() { var o = cc.options[cc.selectedIndex]; return o ? o.dataset.dial : '91'; }
  function ccShow() {
    $('cc-show').textContent = flag(cc.value) + ' +' + ccDial();
    $('f-phone').placeholder = cc.value === 'IN' ? '98765 43210' : 'Mobile number';
  }
  cc.addEventListener('change', ccShow); ccShow();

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
