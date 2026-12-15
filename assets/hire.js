// Hire page: "Share your requirement" form (staff buses, school buses, trucks).
// Sends it to the Supabase Edge Function "enquiry" as division "hire",
// which saves it in public.enquiries and emails EVGO.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var form = $('hire-form');
  if (!form) return;
  var cfg = window.EVGO_DOCS || {};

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
    $('hire-phone').placeholder = c.iso === 'IN' ? '98765 43210' : 'Mobile number';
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
    $('hire-phone').focus({ preventScroll: true });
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
    var inp = $('hire-phone'), v = inp.value.trim();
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
  $('hire-phone').addEventListener('input', detectFromNumber);
  $('hire-phone').addEventListener('blur', detectFromNumber);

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

  function err(msg, el) {
    $('hire-error').textContent = msg || '';
    form.querySelectorAll('.is-invalid').forEach(function (x) { x.classList.remove('is-invalid'); });
    if (el) { el.classList.add('is-invalid'); el.focus(); }
    return false;
  }

  // What to hire: shows the matching questions and relabels the organisation field.
  var TYPES = {
    corporate: { topic: 'Corporate staff buses', org: 'Company name' },
    school: { topic: 'School buses', org: 'School name' },
    cargo: { topic: 'Trucks for cargo movement', org: 'Company name' }
  };
  var typeSel = $('hire-type');
  function showType(t) {
    if (!TYPES[t]) return;
    typeSel.value = t;
    form.querySelectorAll('[data-hire-group]').forEach(function (g) { g.hidden = g.getAttribute('data-hire-group') !== t; });
    $('hire-org-label').textContent = TYPES[t].org;
  }
  typeSel.addEventListener('change', function () { showType(typeSel.value); err(); });
  document.querySelectorAll('[data-hire]').forEach(function (a) {
    a.addEventListener('click', function () { showType(a.getAttribute('data-hire')); });
  });
  var fromHash = (location.hash || '').slice(1);
  if (TYPES[fromHash]) showType(fromHash);

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var t = typeSel.value;
    var org = $('hire-org').value.trim();
    var name = $('hire-name').value.trim();
    var email = $('hire-email').value.trim().toLowerCase();
    var phone = cleanPhone($('hire-phone').value);
    if (!TYPES[t]) return err('Please choose what you want to hire.', typeSel);
    if (org.length < 2) return err('Please enter your ' + TYPES[t].org.toLowerCase() + '.', $('hire-org'));
    if (name.length < 2) return err('Please enter your full name.', $('hire-name'));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return err('Please enter a valid email address.', $('hire-email'));
    if (!phone) return err('Please enter a valid mobile number.', $('hire-phone'));
    if (!$('hire-consent').checked) return err('Please tick the box so we can contact you.', $('hire-consent'));
    err();

    var details = [];
    form.querySelectorAll('[data-hire-group="' + t + '"] [data-q]').forEach(function (f) {
      var v = (f.value || '').trim();
      if (v) details.push([f.getAttribute('data-q'), v]);
    });
    var role = $('hire-role').value.trim();
    if (role) details.push(['Role', role]);
    var payload = {
      division: 'hire',
      topic: TYPES[t].topic,
      details: details,
      name: name, email: email, phone: phone,
      company: org,
      message: $('hire-text').value.trim(),
      website: $('hire-website').value, // honeypot, must stay empty
      page: location.href.split('#')[0]
    };
    var btn = $('hire-send');
    btn.disabled = true; btn.dataset.label = btn.textContent; btn.textContent = 'Sending…';
    fetch(cfg.supabaseUrl + '/functions/v1/enquiry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseAnonKey },
      body: JSON.stringify(payload)
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        if (!res.ok || !res.j.ok) throw new Error(res.j.error || 'failed');
        $('hire-fields').hidden = true;
        $('hire-done').hidden = false;
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      })
      .catch(function () {
        err('Sorry, your requirement could not be sent. Please try again, or email it to ukch@evgo.earth.');
      })
      .then(function () { btn.disabled = false; btn.textContent = btn.dataset.label; });
  });
})();
