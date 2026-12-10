/* EVGO Pilots portal: trip register and pilot pay.
   Data lives in Supabase (see supabase/pilots.sql). Only emails in pilot_staff can read or write. */
(function () {
  'use strict';
  var cfg = window.EVGO_DOCS || {};
  var $ = function (id) { return document.getElementById(id); };
  var main = $('main');

  // ---------- helpers ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function inr(n) { n = Math.round(Number(n) || 0); return (n < 0 ? '− ₹' : '₹') + Math.abs(n).toLocaleString('en-IN'); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) { return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); }
  function parse(s) { var p = s.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function addDays(s, n) { var d = parse(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); }
  function today() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function weekStart(s) { var d = parse(s), wd = (d.getUTCDay() + 6) % 7; return addDays(s, -wd); } // Monday
  function monthStart(s) { return s.slice(0, 8) + '01'; }
  function monthEnd(s) { var d = parse(monthStart(s)); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return iso(d); }
  function addMonths(s, n) { var d = parse(monthStart(s)); d.setUTCMonth(d.getUTCMonth() + n); return iso(d); }
  var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var DOWL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function fmt(s, withDow, withYear) { var d = parse(s); return (withDow ? DOW[d.getUTCDay()] + ' ' : '') + d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + (withYear ? ' ' + d.getUTCFullYear() : ''); }
  function monthName(s) { var d = parse(s); return MONL[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); }
  function rangeLabel(f, t) { return f === t ? fmt(f, true, true) : fmt(f, true, f.slice(0, 4) !== t.slice(0, 4)) + ' – ' + fmt(t, true, true); }
  // Date range picker: one-tap preset chips, ‹ › to step back/forward, and a calendar (tap first day, then last day).
  function presets() {
    var d = today(), w = weekStart(d), m = monthStart(d), lm = addMonths(m, -1);
    return [['td', 'Today', d, d], ['yd', 'Yesterday', addDays(d, -1), addDays(d, -1)], ['tw', 'This week', w, addDays(w, 6)],
      ['lw', 'Last week', addDays(w, -7), addDays(w, -1)], ['tm', 'This month', m, monthEnd(m)], ['lm', 'Last month', lm, monthEnd(lm)]];
  }
  // Profit & Loss uses months and financial years (April to March) instead of days and weeks.
  function fyStart(d) { var y = +d.slice(0, 4); return (+d.slice(5, 7) >= 4 ? y : y - 1) + '-04-01'; }
  function presetsPL() {
    var d = today(), m = monthStart(d), lm = addMonths(m, -1), fy = fyStart(d), ly = (+fy.slice(0, 4) - 1) + '-04-01';
    return [['tm', 'This month', m, monthEnd(m)], ['lm', 'Last month', lm, monthEnd(lm)], ['ty', 'This year', fy, (+fy.slice(0, 4) + 1) + '-03-31'], ['ly', 'Last year', ly, fy.slice(0, 4) + '-03-31']];
  }
  function rangeBar(px, f, t, pre) {
    return '<div class="range" id="' + px + '-range" data-f="' + f + '" data-t="' + t + '"><div class="chips">' + (pre || presets()).map(function (p) {
      return '<button type="button" class="chip' + (p[2] === f && p[3] === t ? ' on' : '') + '" data-pre="' + p[0] + '">' + p[1] + '</button>';
    }).join('') + '</div><div class="rpick"><button type="button" class="rstep" id="' + px + '-prev" aria-label="Earlier">‹</button>' +
      '<button type="button" class="rbtn" id="' + px + '-open" aria-haspopup="dialog">' + esc(rangeLabel(f, t)) + '</button>' +
      '<button type="button" class="rstep" id="' + px + '-next" aria-label="Later">›</button><div class="cal" id="' + px + '-cal" hidden></div></div></div>';
  }
  function bindRange(px, set, pre) {
    var box = $(px + '-range'), cal = $(px + '-cal');
    function go(f, t) { if (!f || !t) return; if (f > t) { var x = f; f = t; t = x; } set(f, t); route_(); }
    box.querySelectorAll('[data-pre]').forEach(function (b) {
      b.onclick = function () { var p = (pre || presets()).filter(function (x) { return x[0] === b.dataset.pre; })[0]; go(p[2], p[3]); };
    });
    function step(dir) {
      var f = box.dataset.f, t = box.dataset.t;
      if (f === monthStart(f) && t === monthEnd(t)) { var nm = (+t.slice(0, 4) - +f.slice(0, 4)) * 12 + (+t.slice(5, 7) - +f.slice(5, 7)) + 1, m = addMonths(f, dir * nm); go(m, monthEnd(addMonths(m, nm - 1))); return; }
      var n = Math.round((parse(t) - parse(f)) / 864e5) + 1; go(addDays(f, dir * n), addDays(t, dir * n));
    }
    $(px + '-prev').onclick = function () { step(-1); };
    $(px + '-next').onclick = function () { step(1); };
    var pickA = null, view = null;
    function draw() {
      var first = parse(view), wd = (first.getUTCDay() + 6) % 7, last = monthEnd(view), f = box.dataset.f, t = box.dataset.t, td = today();
      var h = '<div class="calhd"><button type="button" class="rstep" data-mv="-1" aria-label="Previous month">‹</button><b>' + monthName(view) + '</b><button type="button" class="rstep" data-mv="1" aria-label="Next month">›</button></div>' +
        '<p class="calhint">' + (pickA ? 'Now tap the <b>last</b> day' : 'Tap the <b>first</b> day') + '</p><div class="calgrid">' +
        ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(function (x) { return '<span class="dow">' + x + '</span>'; }).join('');
      for (var i = 0; i < wd; i++) h += '<span></span>';
      for (var d = view; d <= last; d = addDays(d, 1)) {
        var c = 'day';
        if (pickA) { if (d === pickA) c += ' a'; } else if (d >= f && d <= t) c += (d === f || d === t) ? ' a' : ' in';
        if (d === td) c += ' now';
        h += '<button type="button" class="' + c + '" data-d="' + d + '">' + +d.slice(8) + '</button>';
      }
      h += '</div><div class="calft"><button type="button" class="linkbtn" data-x="1">Cancel</button></div>';
      cal.innerHTML = h;
    }
    function close() { cal.hidden = true; pickA = null; document.removeEventListener('click', outside, true); }
    function outside(e) { if (!box.querySelector('.rpick').contains(e.target)) close(); }
    $(px + '-open').onclick = function () {
      if (!cal.hidden) { close(); return; }
      view = monthStart(box.dataset.t || today()); pickA = null; draw(); cal.hidden = false;
      setTimeout(function () { document.addEventListener('click', outside, true); }, 0);
    };
    cal.onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.dataset.mv) { view = addMonths(view, +b.dataset.mv); draw(); return; }
      if (b.dataset.x) { close(); return; }
      if (b.dataset.d) { if (!pickA) { pickA = b.dataset.d; draw(); } else { var a = pickA; close(); go(a, b.dataset.d); } }
    };
  }
  function hhmm(t) { return t ? String(t).slice(0, 5) : ''; }
  function toast(msg, bad) {
    var t = $('toast'); t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, bad ? 6000 : 2600);
  }
  function friendly(e) {
    var m = (e && e.message) || String(e);
    if (/already been paid|locked/i.test(m)) return 'This trip was approved as paid earlier, so it is locked. Run clear-trip-register.sql (or ask for help) to remove old approvals.';
    if (/Nothing left to pay|Only an admin/i.test(m)) return m;
    if (/bigger than 10 MB|Payload too large|exceeded the maximum/i.test(m)) return 'That file is bigger than 10 MB. Take a smaller photo or scan.';
    if (/mime type|not supported/i.test(m)) return 'Only photos (JPG, PNG) or PDF files can be uploaded.';
    if (/pay_items|pilot_approve_pay|schema cache/i.test(m)) return 'Payments need one more setup step: run the latest pilots.sql in Supabase, then refresh this page.';
    if (/trips_service_day_uq|duplicate key/i.test(m)) return 'That trip (same date, service and coach) is already in the register.';
    if (/seats|collection/i.test(m) && /column|schema/i.test(m)) return 'To save seats and collection, the admin needs to run the latest pilots.sql in Supabase first.';
    if (/trips_two_pilots/i.test(m)) return 'Pilot 1 and Pilot 2 must be different people.';
    if (/trips_odo_order/i.test(m)) return 'Odometer Reading (Trip Ending) must be equal to or more than the starting reading.';
    if (/odo_start|odo_end/i.test(m) && /column|schema/i.test(m)) return 'To save odometer readings, the admin needs to run the latest pilots.sql in Supabase first (section 15).';
    if (/row-level security|permission denied/i.test(m)) return 'You do not have permission to do that.';
    if (/fetch|network/i.test(m)) return 'Network problem. Please try again.';
    return m;
  }
  function q(p) { return p.then(function (r) { if (r.error) throw r.error; return r.data; }); }
  // The database returns at most 1000 rows per request: read every row in pages of 1000.
  // make() must return a new query each time, with an order that ends on a unique column (id).
  function qAll(make) {
    var out = [];
    function page(i) { return q(make().range(i, i + 999)).then(function (r) { out = out.concat(r); return r.length === 1000 ? page(i + 1000) : out; }); }
    return page(0);
  }
  var CONF_LINE = 'HIGHLY CONFIDENTIAL - Do not share with others.';
  function csv(name, rows) {
    // Every Excel download starts with the confidentiality line.
    rows = [[CONF_LINE], []].concat(rows);
    var body = rows.map(function (r) { return r.map(function (c) { c = c == null ? '' : String(c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(','); }).join('\r\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + body], { type: 'text/csv;charset=utf-8' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }

  // ---------- Activity log ----------
  // Sign-ins, sign-outs and downloads are recorded for the Admin (adds, edits and deletes are recorded by the database itself).
  // Never blocks or slows the person: if recording fails, the action still happens.
  function logAct(kind, area, summary, details) {
    try {
      var p = Promise.resolve(sb.rpc('pilot_log', { p_kind: kind, p_area: area || null, p_summary: summary || null, p_details: details || null })).then(function () {}, function () {});
      return Promise.race([p, new Promise(function (res) { setTimeout(res, 2500); })]);
    } catch (e) { return Promise.resolve(); }
  }
  function deviceName(ua) {
    ua = ua || ''; if (!ua) return '';
    var os = /iPad/.test(ua) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' + (/Mobile/.test(ua) ? ' phone' : ' tablet') : /Windows/.test(ua) ? 'Windows' : /Macintosh|Mac OS X/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux' : 'Other device';
    var br = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Browser';
    return br + ' on ' + os;
  }

  // ---------- Supabase ----------
  var demo = /[?&]demo=1/.test(location.search) && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var sb;
  if (demo && window.EVGO_PILOTS_DEMO) sb = window.EVGO_PILOTS_DEMO;
  else if (cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase) {
    sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'evgo-pilots-auth' }
    });
  } else { $('not-ready').hidden = false; return; }

  // ---------- state ----------
  var S = { email: '', admin: false, pilots: [], coaches: [], services: [], staff: [], settings: null,
    reg: { from: weekStart(today()), to: addDays(weekStart(today()), 6) }, payMode: 'week',
    pay: { from: addDays(weekStart(today()), -7), to: addDays(weekStart(today()), -1) }, en: { from: monthStart(today()), to: monthEnd(today()) }, oc: { from: monthStart(today()), to: monthEnd(today()), by: 'day', coach: [], svc: [] }, od: { from: monthStart(today()), to: monthEnd(today()), coach: [], svc: [], pilot: [] }, filt: { coach: [], svc: [], pilot: [] } };
  function P(id) { for (var i = 0; i < S.pilots.length; i++) if (S.pilots[i].id === id) return S.pilots[i]; return null; }
  function C(id) { for (var i = 0; i < S.coaches.length; i++) if (S.coaches[i].id === id) return S.coaches[i]; return null; }
  function V(id) { for (var i = 0; i < S.services.length; i++) if (S.services[i].id === id) return S.services[i]; return null; }
  function ST(id) { for (var i = 0; i < (S.stations || []).length; i++) if (S.stations[i].id === id) return S.stations[i]; return null; }
  // Charging entries for a list of trips (fetched in small batches).
  function loadCharges(trips) {
    if (S.noEnergy || !trips.length) return Promise.resolve({});
    var ids = trips.map(function (t) { return t.id; }), parts = [];
    for (var i = 0; i < ids.length; i += 150) parts.push(q(sb.from('trip_charges').select('*').in('trip_id', ids.slice(i, i + 150)).order('id')));
    return Promise.all(parts).then(function (rs) { var by = {}; rs.forEach(function (l) { l.forEach(function (c) { (by[c.trip_id] = by[c.trip_id] || []).push(c); }); }); return by; })
      .catch(function () { return {}; });
  }
  // Unit price (Rs per kWh) of a station on a date = the price with the latest "with effect from" date on or before it.
  // Costs are always worked out from the trip's travel date, so adding a new price never changes earlier costs.
  function priceOn(sid, d) { var b = null; (S.prices || []).forEach(function (p) { if (p.station_id === sid && p.from_date <= d && (!b || p.from_date > b.from_date)) b = p; }); return b; }
  function chCost(c, t) { var p = priceOn(c.station_id, t.travel_date); return p ? Math.round(Number(c.units) * Number(p.price) * 100) / 100 : null; }
  function rate2(n) { return n == null ? '—' : '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function rup(n) { return n == null ? '—' : '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 }); }
  function units(n) { return Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 }); }
  function pname(id) { var p = P(id); return p ? p.full_name : '—'; }
  function route(v) { return v ? v.origin + ' → ' + v.destination : '—'; }
  function defRate(cycle) { return Number(cycle === 'monthly' ? S.settings.monthly_rate : S.settings.weekly_rate); }
  function rateFor(p, cycle) { var v = cycle === 'monthly' ? p.monthly_rate : p.weekly_rate; return v != null && v !== '' ? Number(v) : defRate(cycle); }
  // Pay date for dates ending on 'to': weekly = the next chosen weekday after 'to'; monthly = chosen day of the month after 'to'.
  function payDateFor(mode, to) {
    if (mode === 'month') { var n = addMonths(to, 1); return n.slice(0, 8) + pad(Number(S.settings.monthly_pay_day)); }
    var wd = Number(S.settings.weekly_pay_day) % 7, d = addDays(to, 1); while (parse(d).getUTCDay() !== wd) d = addDays(d, 1); return d;
  }

  function loadRef() {
    return Promise.all([
      q(sb.from('pilots').select('*').order('full_name')),
      q(sb.from('coaches').select('*').order('reg_no')),
      q(sb.from('services').select('*').order('origin').order('dep_time')),
      q(sb.from('pilot_staff').select('*').order('email')),
      q(sb.from('pay_settings').select('*').eq('id', 1))
    ]).then(function (r) {
      return q(sb.from('charging_stations').select('*').order('name')).then(function (st) { S.stations = st; S.noEnergy = false; }, function () { S.stations = []; S.noEnergy = true; })
        .then(function () { return S.noEnergy ? [] : q(sb.from('station_prices').select('*').order('station_id').order('from_date')).then(function (pr) { S.noPrice = false; return pr; }, function () { S.noPrice = true; return []; }); })
        .then(function (pr) { S.prices = pr; })
        .then(function () { return q(sb.from('amenity_rates').select('*').order('from_date')).then(function (ar) { S.arates = ar; S.noAmen = false; }, function () { S.arates = []; S.noAmen = true; }); })
        .then(function () { return r; });
    }).then(function (r) {
      S.pilots = r[0]; S.coaches = r[1]; S.services = r[2]; S.staff = r[3]; S.settings = r[4][0] || { weekly_rate: 350, monthly_rate: 450, weekly_pay_day: 1, monthly_pay_day: 1 };
      var me = S.staff.filter(function (s) { return s.email === S.email; })[0];
      S.admin = !!(me && me.role === 'admin');
      // Share Holders and Auditors see everything but cannot add, edit or delete (the database enforces this too).
      S.ro = !!(me && (me.role === 'shareholder' || me.role === 'auditor'));
      document.body.classList.toggle('ro', S.ro);
      document.body.classList.toggle('noadm', !S.admin); // Settings tab is for admins only
      // Money pages (GST & Commission, Expenses, Loans & EMI, Profit & Loss): only the Admin enters; everyone else views.
      S.money = true;
      $('who-role').textContent = roleName(me ? me.role : '') + (S.ro ? ' (view only)' : '') + ' · ';
      return S.money ? loadFin() : null;
    });
  }
  function roleName(r) { return r === 'admin' ? 'Admin' : r === 'shareholder' ? 'Share Holder' : r === 'auditor' ? 'Auditor' : 'Command Center Executive'; }
  function loadTrips(from, to) {
    return qAll(function () { return sb.from('trips').select('*').gte('travel_date', from).lte('travel_date', to).order('travel_date').order('id'); });
  }
  function loadAdj(from, to) {
    return qAll(function () { return sb.from('pilot_adjustments').select('*').gte('on_date', from).lte('on_date', to).order('on_date').order('id'); });
  }
  function sortTrips(t) {
    return t.sort(function (a, b) {
      if (a.travel_date !== b.travel_date) return a.travel_date < b.travel_date ? -1 : 1;
      var da = depOf(a), db = depOf(b), va = V(a.service_id) || {}, vb = V(b.service_id) || {};
      return da < db ? -1 : da > db ? 1 : (va.origin || '') < (vb.origin || '') ? -1 : 1;
    });
  }

  // ---------- pay calculation ----------
  // One completed one-way trip = one paid trip, for Pilot 1 and Pilot 2 alike. Whether a pilot is paid
  // weekly or monthly is chosen in Payments; the matching per-trip amount applies. pay_items records
  // exactly which trip seats were paid, so nothing is paid twice.
  // Until the latest pilots.sql is run, pay_items doesn't exist: treat it as "nothing paid yet" so trips still show.
  function noItems(e) { if (/pay_items|schema cache/i.test(String(e && e.message || e))) { S.noPayTable = true; return []; } throw e; }
  function loadItems(from, to) { return q(sb.from('pay_items').select('*').gte('on_date', from).lte('on_date', to)).catch(noItems); }
  function payModel(trips, adj, items, mode) {
    var cyc = mode === 'month' ? 'monthly' : 'weekly', by = {}, paidSeat = {}, paidAdj = {};
    items.forEach(function (i) { if (i.trip_id) paidSeat[i.trip_id + '-' + i.seat] = i; else paidAdj[i.adj_id] = i; });
    function row(id) { var p = P(id); if (!p) return null; return by[id] || (by[id] = { pilot: p, rate: rateFor(p, cyc), trips: [], adj: [], paid: [], amount: 0, adjTotal: 0, paidTotal: 0 }); }
    trips.forEach(function (t) {
      if (t.status !== 'completed') return;
      [t.pilot1_id, t.pilot2_id].forEach(function (id, k) {
        if (!id) return; var r = row(id); if (!r) return; var it = paidSeat[t.id + '-' + (k + 1)];
        if (it) { r.paid.push({ t: t, seat: k + 1, item: it }); r.paidTotal += Number(it.amount); }
        else { r.trips.push({ t: t, seat: k + 1 }); r.amount += r.rate; }
      });
    });
    adj.forEach(function (a) { var r = row(a.pilot_id); if (!r) return; var it = paidAdj[a.id];
      if (it) { r.paid.push({ a: a, item: it }); r.paidTotal += Number(it.amount); } else { r.adj.push(a); r.adjTotal += Number(a.amount); } });
    return Object.keys(by).map(function (k) { var r = by[k]; r.net = r.amount + r.adjTotal; return r; })
      .sort(function (a, b) { return a.pilot.full_name.localeCompare(b.pilot.full_name); });
  }
  function paidSet(items) { var o = {}; items.forEach(function (i) { if (i.trip_id) o[i.trip_id] = i; }); return o; }

  // ---------- auth ----------
  var pendingEmail = '';
  function showLogin() { $('app').hidden = true; $('login').hidden = false; $('f-email').hidden = false; $('f-code').hidden = true; $('in-email').focus(); }
  $('f-email').addEventListener('submit', function (e) {
    e.preventDefault(); $('err-email').textContent = '';
    var em = $('in-email').value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { $('err-email').textContent = 'Please enter a valid email.'; return; }
    var b = $('btn-send'); b.disabled = true; b.textContent = 'Sending…';
    sb.auth.signInWithOtp({ email: em, options: { shouldCreateUser: true } }).then(function (r) {
      b.disabled = false; b.textContent = 'Send code';
      if (r.error) { $('err-email').textContent = /rate|seconds|security/i.test(r.error.message) ? 'Too many attempts. Please wait a minute and try again.' : 'Could not send the code. Please try again.'; return; }
      pendingEmail = em; $('sent-to').textContent = em; $('f-email').hidden = true; $('f-code').hidden = false; $('in-code').value = ''; $('in-code').focus();
    }, function () { b.disabled = false; b.textContent = 'Send code'; $('err-email').textContent = 'Network problem. Please try again.'; });
  });
  $('btn-back').onclick = function () { $('f-code').hidden = true; $('f-email').hidden = false; $('err-code').textContent = ''; };
  $('f-code').addEventListener('submit', function (e) {
    e.preventDefault(); $('err-code').textContent = '';
    var tok = $('in-code').value.replace(/\D/g, '');
    if (tok.length < 6) { $('err-code').textContent = 'Please enter the code from the email.'; return; }
    var b = $('btn-verify'); b.disabled = true; b.textContent = 'Checking…';
    sb.auth.verifyOtp({ email: pendingEmail, token: tok, type: 'email' }).then(function (r) {
      b.disabled = false; b.textContent = 'Sign in';
      if (r.error || !r.data || !r.data.session) { $('err-code').textContent = 'That code is not right or has expired.'; return; }
      start(r.data.session, true);
    }, function () { b.disabled = false; b.textContent = 'Sign in'; $('err-code').textContent = 'Network problem. Please try again.'; });
  });
  $('btn-out').onclick = function () { idleStop(); logAct('signout', 'auth', 'Signed out').then(function () { return signOutHere(); }).then(function () { location.hash = ''; showLogin(); }); };

  // Signing out (by button, auto sign-out or refusal) ends the sign-in on THIS device only.
  // Supabase's default ("global") would also cancel the sign-in on every other phone/computer,
  // which then dropped out later without warning and without a log entry.
  function signOutHere() { return sb.auth.signOut({ scope: 'local' }); }

  // ---------- Auto sign-out ----------
  // Signs out after 30 minutes with no activity (in any open tab), with a 1-minute warning.
  // Also applies when the portal is reopened later: an old sign-in is not reused.
  var IDLE_MS = 30 * 60e3, WARN_MS = 60e3, IDLE_KEY = 'evgo-pilots-last-active', idleT = null, idleSeen = 0;
  function idleGet() { try { return +localStorage.getItem(IDLE_KEY) || 0; } catch (e) { return idleSeen; } }
  function idleMark() { idleSeen = Date.now(); try { localStorage.setItem(IDLE_KEY, String(idleSeen)); } catch (e) {} }
  function idleBar(left) {
    var b = $('idle-bar');
    if (left == null) { if (b) b.hidden = true; return; }
    if (!b) {
      b = document.createElement('div'); b.id = 'idle-bar'; b.className = 'idlebar'; b.setAttribute('role', 'alert');
      b.innerHTML = '<span id="idle-msg"></span><button type="button" class="btn sm" id="idle-stay">Stay signed in</button>';
      document.body.appendChild(b);
      $('idle-stay').onclick = function () { idleMark(); idleBar(null); };
    }
    b.hidden = false; $('idle-msg').textContent = 'No activity for a while. You will be signed out in ' + Math.max(0, Math.ceil(left / 1000)) + ' seconds.';
  }
  function idleOut() {
    idleStop();
    // Another tab on this device may already have signed out: then there is nothing to sign out or log.
    Promise.resolve(sb.auth.getSession()).then(function (r) { return r && r.data && r.data.session; }, function () { return true; }).then(function (s) {
      if (!s) return;
      return logAct('auto_signout', 'auth', 'Signed out automatically on this device after 30 minutes without activity').then(function () { return signOutHere(); });
    }).then(null, function () {}).then(function () {
      location.hash = ''; showLogin();
      $('err-email').textContent = 'You were signed out after 30 minutes without activity. Enter your email to sign in again.';
    });
  }
  function idleCheck() {
    if ($('app').hidden) return;
    var idle = Date.now() - Math.max(idleGet(), idleSeen);
    if (idle >= IDLE_MS) idleOut(); else if (idle >= IDLE_MS - WARN_MS) idleBar(IDLE_MS - idle); else idleBar(null);
  }
  function idleStart() { idleMark(); idleBar(null); clearInterval(idleT); idleT = setInterval(idleCheck, 1000); }
  function idleStop() { clearInterval(idleT); idleT = null; idleBar(null); try { localStorage.removeItem(IDLE_KEY); } catch (e) {} }
  ['click', 'keydown', 'touchstart', 'scroll', 'mousemove'].forEach(function (ev) {
    window.addEventListener(ev, function () {
      if (!idleT || (idleBar && $('idle-bar') && !$('idle-bar').hidden)) return; // while warning shows, only "Stay signed in" keeps you in
      if (Date.now() - idleSeen > 5000) idleMark();
    }, { passive: true, capture: true });
  });
  if (sb.auth.onAuthStateChange) sb.auth.onAuthStateChange(function (ev) { if (ev === 'SIGNED_OUT' && !$('app').hidden) { idleStop(); location.hash = ''; showLogin(); } });

  function start(session, fresh) {
    S.email = (session.user.email || '').toLowerCase();
    q(sb.rpc('pilot_is_staff')).then(function (ok) {
      if (!ok) {
        (fresh ? logAct('denied') : Promise.resolve()).then(function () { signOutHere(); });
        showLogin(); $('err-email').textContent = S.email + ' is not on the list of people who can sign in. Ask the admin to add you.';
        return;
      }
      $('who-email').textContent = S.email;
      if (fresh) logAct('signin', 'auth', 'Signed in', { device: deviceName(navigator.userAgent), screen: screen.width + '×' + screen.height });
      return loadRef().then(function () {
        $('login').hidden = true; $('app').hidden = false;
        idleStart();
        // Every fresh sign-in opens on Home (all roles); reopening a still-signed-in tab keeps its page.
        if (fresh && location.hash !== '#home') try { history.replaceState(null, '', location.pathname + location.search + '#home'); } catch (e) { location.hash = '#home'; }
        route_();
      });
    }).catch(function (e) { showLogin(); $('err-email').textContent = friendly(e); });
  }

  // ---------- Multiple-choice filter ----------
  // A button that opens a list of tick boxes. Nothing ticked = all.
  function msel(k, list, sel, label, allTxt, many) {
    var n = sel.length, one = n === 1 ? list.filter(function (x) { return String(x.id) === sel[0]; })[0] : null;
    var txt = !n ? allTxt : one ? label(one) : n + ' ' + many;
    return '<div class="msel" id="fl-' + k + '"><button type="button" class="mselb' + (n ? ' on' : '') + '" aria-haspopup="true">' + esc(txt) + ' <span aria-hidden="true">▾</span></button>' +
      '<div class="mselp" hidden><div class="mselh"><button type="button" class="linkbtn" data-all>Tick all</button><button type="button" class="linkbtn" data-none>Clear</button></div><div class="msell">' +
      list.map(function (x) { return '<label class="chk"><input type="checkbox" value="' + x.id + '"' + (sel.indexOf(String(x.id)) >= 0 ? ' checked' : '') + '> ' + esc(label(x)) + (x.active === false ? ' <span class="sub">(not in use)</span>' : '') + '</label>'; }).join('') +
      '</div><div class="mself"><button type="button" class="btn sm" data-ok>Apply</button></div></div></div>';
  }
  // Only one filter list is open at a time. Tapping outside it applies the ticks (Escape cancels).
  // If the ticks changed, the page reloads with the new filter and that outside tap is not passed on to the page
  // (it would land on a button that is being replaced). If nothing changed, the list just closes and the tap goes through,
  // so tapping another filter opens that one straight away.
  var mselOpen = null;
  document.addEventListener('click', function (e) {
    var o = mselOpen; if (!o) return;
    if (!o.box.isConnected) { mselOpen = null; return; }
    if (o.box.contains(e.target)) return;
    if (o.close(true) && main.contains(e.target)) { e.stopPropagation(); e.preventDefault(); }
  }, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && mselOpen && mselOpen.box.isConnected) { mselOpen.close(false); } });
  function bindMsel(k, set) {
    var box = $('fl-' + k); if (!box) return;
    var pop = box.querySelector('.mselp'), btn = box.querySelector('.mselb'), boxes = pop.querySelectorAll('input'), was = [], start = '';
    btn.setAttribute('aria-expanded', 'false');
    // Nothing ticked, or everything ticked, both mean "all".
    function val() { var v = Array.prototype.filter.call(boxes, function (c) { return c.checked; }).map(function (c) { return c.value; }); return v.length === boxes.length ? [] : v; }
    function key(v) { return v.slice().sort().join(','); }
    function close(applyIt) {
      pop.hidden = true; btn.setAttribute('aria-expanded', 'false');
      if (mselOpen && mselOpen.box === box) mselOpen = null;
      if (!applyIt) { boxes.forEach(function (c, i) { c.checked = was[i]; }); return false; }
      var v = val(); if (key(v) === start) return false;
      set(v); return true;
    }
    btn.onclick = function () {
      if (!pop.hidden) { close(true); return; }
      if (mselOpen && mselOpen.box !== box && mselOpen.box.isConnected && mselOpen.close(true)) return; // another list had changes: the page reloads with them
      was = Array.prototype.map.call(boxes, function (c) { return c.checked; }); start = key(val());
      pop.hidden = false; btn.setAttribute('aria-expanded', 'true');
      mselOpen = { box: box, close: close };
    };
    pop.querySelector('[data-ok]').onclick = function () { close(true); };
    pop.querySelector('[data-all]').onclick = function () { boxes.forEach(function (c) { c.checked = true; }); };
    pop.querySelector('[data-none]').onclick = function () { boxes.forEach(function (c) { c.checked = false; }); };
  }

  // ---------- Two-step delete confirmation ----------
  // Step 1 shows exactly what will be deleted. Step 2 needs the word DELETE typed in. Only then the delete runs.
  function confirmDelete(title, lines, onYes) {
    var old = $('cd-ov'); if (old) old.remove();
    var ov = document.createElement('div'); ov.id = 'cd-ov'; ov.className = 'cdov';
    var shown = lines.slice(0, 8).map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + (lines.length > 8 ? '<li>…and ' + (lines.length - 8) + ' more</li>' : '');
    ov.innerHTML = '<div class="cdbox" role="dialog" aria-modal="true" aria-labelledby="cd-h"><h3 id="cd-h">' + esc(title) + '</h3><ul class="cdl">' + shown + '</ul>' +
      '<div id="cd-1"><p class="muted">This cannot be undone. Charging entries on these trips are deleted too.</p><div class="row" style="margin:0"><button type="button" class="btn red" id="cd-next">Yes, continue</button><button type="button" class="btn g" id="cd-x1">Cancel</button></div></div>' +
      '<div id="cd-2" hidden><label for="cd-in">Step 2 of 2: type <b>DELETE</b> to confirm</label><input id="cd-in" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="DELETE">' +
      '<div class="row" style="margin:12px 0 0"><button type="button" class="btn red" id="cd-go" disabled>Delete permanently</button><button type="button" class="btn g" id="cd-x2">Cancel</button></div><p class="err" id="cd-err"></p></div></div>';
    document.body.appendChild(ov);
    function close() { ov.remove(); document.removeEventListener('keydown', esc_); }
    function esc_(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', esc_);
    ov.onclick = function (e) { if (e.target === ov) close(); };
    $('cd-x1').onclick = close; $('cd-x2').onclick = close;
    $('cd-next').onclick = function () { $('cd-1').hidden = true; $('cd-2').hidden = false; $('cd-in').focus(); };
    $('cd-in').oninput = function () { $('cd-go').disabled = $('cd-in').value.trim().toUpperCase() !== 'DELETE'; };
    $('cd-go').onclick = function () {
      if ($('cd-in').value.trim().toUpperCase() !== 'DELETE') return;
      $('cd-go').disabled = true; $('cd-go').textContent = 'Deleting…';
      Promise.resolve(onYes()).then(close, function (e) { $('cd-go').disabled = false; $('cd-go').textContent = 'Delete permanently'; $('cd-err').textContent = friendly(e); });
    };
  }
  function tripLine(t) { return fmt(t.travel_date, true, true) + ' · ' + tripLabel(t) + ' · ' + tripCode(t) + ' · ' + ((C(t.coach_id) || {}).reg_no || ''); }

  // Downloads (Excel, PDF, WhatsApp share) are recorded for the Admin with the report, dates and filters used.
  var DLS = { 'dl': ['Trip Register', 'Excel', 'reg'], 'tr-pdf': ['Trip Register', 'PDF', 'reg'], 'en-dl': ['Energy', 'Excel', 'en'], 'en-pdf': ['Energy', 'PDF', 'en'], 'od-dl': ['Odometer Statistics', 'Excel', 'od'], 'od-pdf': ['Odometer Statistics', 'PDF', 'od'],
    'oc-dl': ['Occupancy & ASP', 'Excel', 'oc'], 'oc-pdf': ['Occupancy & ASP', 'PDF', 'oc'], 'pm-dl': ['Payments', 'Excel', 'pay'], 'pm-pdf': ['Payments', 'PDF', 'pay'],
    'rs-pdf': ['Reschedule plan', 'PDF', ''], 'rs-wa': ['Reschedule plan', 'WhatsApp share', ''], 'al-dl': ['Activity Log', 'Excel', 'al'], 'al-pdf': ['Activity Log', 'PDF', 'al'], 'am-dl': ['Amenities & Tolls', 'Excel', 'am'], 'am-pdf': ['Amenities & Tolls', 'PDF', 'am'], 'pl-dl': ['Profit & Loss', 'Excel', 'pl'], 'pl-pdf': ['Profit & Loss', 'PDF', 'pl'] };
  function dlFilters(k) {
    var r = k === 'reg' ? S.reg : k === 'en' ? S.en : k === 'od' ? S.od : k === 'oc' ? S.oc : k === 'pay' ? S.pay : k === 'al' ? S.al : k === 'am' ? S.amr : k === 'pl' ? S.pl : null, f = [];
    var cn = function (l) { return l.map(function (id) { return (C(+id) || {}).reg_no; }).join(', '); }, vn = function (l) { return l.map(function (id) { var v = V(+id); return v ? svcLabel(v) : ''; }).join(', '); };
    if (k === 'reg') { if (S.filt.coach.length) f.push('Coach: ' + cn(S.filt.coach)); if (S.filt.svc.length) f.push('Service: ' + vn(S.filt.svc)); if (S.filt.pilot.length) f.push('Pilot: ' + S.filt.pilot.map(function (id) { return pname(+id); }).join(', ')); }
    if (k === 'en' && (S.enSts || []).length) f.push('Station: ' + S.enSts.map(function (id) { return (ST(+id) || {}).name; }).join(', '));
    if (k === 'oc') { if (S.oc.coach.length) f.push('Coach: ' + cn(S.oc.coach)); if (S.oc.svc.length) f.push('Service: ' + vn(S.oc.svc)); }
    if (k === 'od') { if (S.od.coach.length) f.push('Coach: ' + cn(S.od.coach)); if (S.od.svc.length) f.push('Service: ' + vn(S.od.svc)); if (S.od.pilot.length) f.push('Pilot: ' + S.od.pilot.map(function (id) { return pname(+id); }).join(', ')); }
    if (k === 'am') { if (S.amr.coach.length) f.push('Coach: ' + cn(S.amr.coach)); }
    if (k === 'pay') f.push((S.payMode === 'month' ? 'Monthly' : 'Weekly') + ' amount');
    if (k === 'al') { if (S.al.who.length) f.push('Person: ' + S.al.who.join(', ')); if (S.al.kind.length) f.push('Type: ' + S.al.kind.map(function (x) { return (AK[x] || [x])[0]; }).join(', ')); if (S.al.area.length) f.push('Section: ' + S.al.area.map(areaName).join(', ')); }
    return { from: r ? r.from : null, to: r ? r.to : null, filters: f };
  }
  main.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('button,a'), d = b && DLS[b.id]; if (!d) return;
    var x = dlFilters(d[2]);
    logAct('download', d[0], d[0] + ' · ' + d[1] + (x.from ? ' · ' + rangeLabel(x.from, x.to) : '') + (x.filters.length ? ' · ' + x.filters.join(' · ') : ''), { report: d[0], format: d[1], from: x.from, to: x.to, filters: x.filters });
  }, true);

  // ---------- routing ----------
  var views = { home: vHome, occ: vOcc, odo: vOdo, trips: vTrips, add: vAdd, pilots: vPilots, lists: vLists, pay: vPay, slip: vPay, stations: vStations, energy: vEnergy, resched: vResched, settings: vSettings, activity: vActivity, sugg: vSugg, items: vItems, amen: vAmen, amenr: vAmenR, rev: function () { S.ratePage = 'rev'; return vRev(); }, maint: function () { S.ratePage = 'maint'; return vRev(); }, exp: vExp, loans: vLoans, pl: vPL };
  // Each page load gets a number. If the page is opened again (new dates or filters, another tap) before the data for an
  // earlier load arrives, the earlier load is dropped so it can't paint old figures over the new ones.
  var routeGen = 0;
  function fresh(p) { var g = routeGen; return p.then(function (x) { return g === routeGen ? x : new Promise(function () {}); }); }
  function route_() {
    routeGen++; mselOpen = null;
    var h = (location.hash || '#home').slice(1), m = h.match(/^(\w+)(?:\/(.+))?$/) || [];
    var v = m[1] === 'slip' ? 'pay' : views[m[1]] ? m[1] : 'home';
    if (!S.admin && (v === 'settings' || v === 'activity')) v = 'home';
    // Settings and Activity Log are for admins only
    if (S.ro && v === 'add') { v = 'trips'; m = []; } // Share Holders and Auditors: view only, no adding or editing trips
    document.querySelectorAll('#tabs a').forEach(function (a) { a.classList.toggle('on', a.dataset.v === v); });
    navSync(); S.dirty = false;
    main.innerHTML = '<p class="empty">Loading…</p>';
    Promise.resolve(views[v](m[2])).catch(function (e) { main.innerHTML = '<div class="card"><p class="err">' + esc(friendly(e)) + '</p></div>'; });
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', function () { if (!$('app').hidden) route_(); });
  // ---------- EVGO logo = refresh: reloads the lists and the current page (same tab, same dates and filters, stays signed in) ----------
  // Anything typed or picked on the page counts as unsaved until the page changes or reloads.
  ['input', 'change'].forEach(function (ev) { main.addEventListener(ev, function (e) { var t = e.target, form = /^#(add|settings)|\//.test(location.hash);
    if (!e.isTrusted || t.id === 'pl-q' || t.closest('.range, .rpick, .msel, .mselp, .chips')) return;
    if (t.matches('textarea, input[type=text], input[type=number], input[type=tel], input[type=email], input:not([type])') || (form && t.matches('select, input[type=date], input[type=time]'))) S.dirty = true; }); });
  // EVGO logo: goes to Home with fresh data (asks first if something typed is not saved).
  function refreshTo(hash, btn, msg) {
    if (S.dirty && !window.confirm('You have typed something that is not saved yet. Leave anyway? What you typed will be lost.')) return;
    if (btn) btn.classList.add('spin');
    loadRef().then(function () { if (hash && location.hash !== hash) { S.dirty = false; location.hash = hash; } else route_(); if (msg) toast(msg); }, function (e) { toast(friendly(e), true); })
      .then(function () { if (btn) setTimeout(function () { btn.classList.remove('spin'); }, 400); });
  }
  $('btn-home').onclick = function (e) { e.preventDefault(); navClose(); refreshTo('#home'); };
  // ---------- Home ----------
  // Greeting follows India time (IST): morning before 12 noon, afternoon 12 noon to 5 PM, evening from 5 PM. Updates every minute while Home is open.
  function istNow() { var p = {}; try { new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; }); } catch (e) {}
    return p.year ? { d: p.year + '-' + p.month + '-' + p.day, h: +p.hour } : { d: today(), h: new Date().getHours() }; }
  function homeClock() {
    var h1 = $('h-hi'), dt = $('h-date'); if (!h1) return;
    var n = istNow(), first = h1.getAttribute('data-first');
    h1.textContent = (n.h < 12 ? 'Good morning' : n.h < 17 ? 'Good afternoon' : 'Good evening') + (first ? ', ' + first : '');
    dt.textContent = fmt(n.d, true, true);
  }
  setInterval(homeClock, 60e3);
  function vHome() {
    var me = S.staff.filter(function (x) { return (x.email || '').toLowerCase() === (S.email || '').toLowerCase(); })[0] || {}, d = istNow().d, m0 = monthStart(d);
    var first = (me.full_name || '').trim(); // Name exactly as entered in Settings > Who can sign in? (no name: greeting only)
    // This month so far, entire fleet (all coaches, all services). Same sums as Occupancy & ASP, Energy and Odometer Statistics for these dates.
    return fresh(loadTrips(m0, d)).then(function (tm) {
      tm = tm.filter(function (t) { return t.status === 'completed'; });
      return fresh(loadCharges(tm)).then(function (ch) {
        var un = 0, km = 0, nk = 0, o = occSum(tm);
        Object.keys(ch).forEach(function (k) { ch[k].forEach(function (c) { un += Number(c.units) || 0; }); });
        tm.forEach(function (t) { var k = odoKm(t); if (k != null) { km += k; nk++; } });
        var groups = [].map.call(document.querySelectorAll('#tabs .grp'), function (g) {
          var links = [].filter.call(g.querySelectorAll('.dd a'), function (a) { return getComputedStyle(a).display !== 'none' && getComputedStyle(g).display !== 'none'; });
          if (!links.length) return '';
          return '<div class="hgrp"><h3>' + esc(g.querySelector('.gb').firstChild.textContent) + '</h3>' + links.map(function (a) {
            return '<a class="hlink" href="' + a.getAttribute('href') + '"><b>' + esc(a.firstChild.textContent) + '</b><small>' + esc(a.querySelector('small').textContent) + '</small><i aria-hidden="true">›</i></a>';
          }).join('') + '</div>';
        }).join('');
        main.innerHTML = '<section class="hero"><div class="htext"><p class="hdate" id="h-date"></p><h1 id="h-hi" data-first="' + esc(first) + '"></h1>' +
          '<p class="muted">Welcome to the EVGO Pilots portal. ' + (S.ro ? 'You can view every report, download Excel and PDF files, and add tasks to the calendar below.' : 'Add today\'s trips, check the register and download reports.') + '</p>' +
          (S.ro ? '<a class="btn" href="#trips">Open Trip Register</a>' : '<div class="hcta"><a class="btn" href="#add">+ Add trip</a><a class="btn ghost" href="#trips">Trip Register</a></div>') + '</div>' +
          '<div class="hpic"><picture><source srcset="../assets/evgo-ebus-800.webp" type="image/webp"><img src="../assets/evgo-ebus.jpg" alt="EVGO electric bus"></picture></div></section>' +
          '<div class="hmon"><h3>' + esc(monthName(m0)) + ' so far · entire fleet</h3><span class="muted small">' + esc(rangeLabel(m0, d)) + ' · ' + tm.length + ' trip' + (tm.length === 1 ? '' : 's') + '</span></div>' +
          '<div class="grid k4 hk">' +
          kpi(pctS(o.pct), 'Occupancy', o.n ? o.sold.toLocaleString('en-IN') + ' of ' + o.seats.toLocaleString('en-IN') + ' seats sold' : 'No seat counts yet') +
          kpi(o.nc ? inr2(o.col) : '—', 'Collection', o.nc ? o.nc + ' trip' + (o.nc > 1 ? 's' : '') + ' · Including Commission and GST' : 'Not entered yet') +
          kpi(un ? units(un) : '—', 'Energy consumed (kWh)', 'Units charged') +
          kpi(nk ? kmS(km) : '—', 'Odometer (km)', nk ? 'Km run on ' + nk + ' of ' + tm.length + ' trips' : 'No ending readings yet') +
          '</div>' +
          '<section class="card hcal" id="h-cal"><div class="ev-top"><h3>Calendar</h3></div><p class="empty">Loading…</p></section>' +
          '<div class="hgrps">' + groups + '</div>';
        homeClock(); homeCal();
      });
    });
  }
  // ---------- Home calendar: tasks ----------
  // Everyone who can sign in (Share Holders and Auditors too) can add, edit and delete any task. This is the one place
  // where view-only roles can change something. Dates and times are India time (IST); time is optional (all day).
  function evTime(t) { if (!t) return 'All day'; var h = +String(t).slice(0, 2), m = String(t).slice(3, 5); return (h % 12 || 12) + ':' + m + ' ' + (h < 12 ? 'AM' : 'PM'); }
  function evSort(a, b) { return a.on_date < b.on_date ? -1 : a.on_date > b.on_date ? 1 : (a.at_time || '') < (b.at_time || '') ? -1 : (a.at_time || '') > (b.at_time || '') ? 1 : a.id - b.id; }
  var calGen = 0;
  function homeCal() {
    var box = $('h-cal'); if (!box) return;
    var td = istNow().d, H = S.hc || (S.hc = { view: monthStart(td), sel: null, form: null });
    var from = H.view < td ? H.view : td, to = addDays(td, 365) > monthEnd(H.view) ? addDays(td, 365) : monthEnd(H.view), g = ++calGen;
    var ppl = S.hcPeople ? Promise.resolve(S.hcPeople) : q(sb.rpc('pilot_people')).then(function (r) { return (S.hcPeople = Array.isArray(r) ? r : []); }, function () { return []; });
    return Promise.all([qAll(function () { return sb.from('pilot_events').select('*').gte('on_date', from).lte('on_date', to).order('on_date').order('id'); }), ppl]).then(function (rr) {
      var all = rr[0];
      if (g !== calGen || !$('h-cal')) return;
      all.sort(evSort); S.hcEv = all;
      var byDay = {}; all.forEach(function (e) { (byDay[e.on_date] = byDay[e.on_date] || []).push(e); });
      // month grid (Monday first)
      var first = parse(H.view), wd = (first.getUTCDay() + 6) % 7, last = monthEnd(H.view);
      var grid = '<div class="ev-hd"><button type="button" class="rstep" data-evm="-1" aria-label="Previous month">‹</button><b>' + monthName(H.view) + '</b><button type="button" class="rstep" data-evm="1" aria-label="Next month">›</button>' +
        (H.view !== monthStart(td) ? '<button type="button" class="linkbtn ev-today" data-evm="0">Today</button>' : '') + '</div><div class="ev-grid">' +
        ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(function (x) { return '<span class="dow">' + x + '</span>'; }).join('');
      for (var i = 0; i < wd; i++) grid += '<span class="ev-pad"></span>';
      for (var d = H.view; d <= last; d = addDays(d, 1)) {
        var l = byDay[d] || [], c = 'ev-day' + (d === td ? ' now' : '') + (d === H.sel ? ' sel' : '') + (d < td ? ' past' : '') + (l.length ? ' has' : '');
        grid += '<button type="button" class="' + c + '" data-evd="' + d + '" aria-label="' + esc(fmt(d, true, true) + (l.length ? ', ' + l.length + ' task' + (l.length > 1 ? 's' : '') : '')) + '"><span class="dn">' + +d.slice(8) + '</span>' +
          (l.length ? '<span class="ev-dots">' + l.slice(0, 3).map(function () { return '<i></i>'; }).join('') + (l.length > 3 ? '<em>+' + (l.length - 3) + '</em>' : '') + '</span>' +
            '<span class="ev-mini">' + l.slice(0, 2).map(function (e) { return '<span>' + esc(e.title) + '</span>'; }).join('') + (l.length > 2 ? '<span class="more">+' + (l.length - 2) + ' more</span>' : '') + '</span>' : '') + '</button>';
      }
      grid += '</div><p class="ev-key"><span class="muted">Tap a day to see its tasks or add one</span></p>';
      // right side: one day, or everything upcoming
      var list, head;
      if (H.sel) {
        list = byDay[H.sel] || [];
        head = '<div class="ev-lh"><div><h3>' + esc(fmt(H.sel, true, true)) + (H.sel === td ? ' · Today' : '') + '</h3><span class="sub">' + (list.length ? list.length + ' task' + (list.length > 1 ? 's' : '') : 'No tasks') + '</span></div>' +
          '<button type="button" class="linkbtn" data-evup>Show upcoming</button></div>';
      } else {
        list = all.filter(function (e) { return e.on_date >= td; }).slice(0, 8);
        head = '<div class="ev-lh"><div><h3>Upcoming tasks</h3><span class="sub">' + (list.length ? 'From today' + (list.length === 8 ? ' · next 8 shown, tap a day for more' : '') : 'No tasks yet') + '</span></div></div>';
      }
      var form = H.form ? evForm(H.form, td) : '<button type="button" class="btn ev-add" data-evadd>+ Add a task' + (H.sel ? ' on ' + esc(fmt(H.sel, false, false)) : '') + '</button>';
      // Coming up: the next few tasks from today in any month, so nobody has to page through the calendar to find them.
      var soon = all.filter(function (e) { return e.on_date >= td && e.on_date !== H.sel; }).slice(0, 5);
      var soonH = H.sel ? '<div class="ev-soon"><h4>Coming up</h4>' + (soon.length ? soon.map(function (e) {
        return '<button type="button" class="ev-sr" data-evgo="' + e.on_date + '"><span class="ev-sd">' + esc(fmt(e.on_date, true, e.on_date.slice(0, 4) !== td.slice(0, 4))) + '</span><b>' + esc(e.title) + '</b>' + (e.visible_to && e.visible_to.length ? '<i aria-label="Only some people">🔒</i>' : '') + '</button>';
      }).join('') + (all.filter(function (e) { return e.on_date >= td && e.on_date !== H.sel; }).length > 5 ? '<button type="button" class="linkbtn ev-all" data-evup>See all upcoming</button>' : '') : '<p class="sub">No other upcoming tasks.</p>') + '</div>' : '';
      var lastDay = '';
      var items = list.map(function (e) {
        var dh = '';
        if (!H.sel && e.on_date !== lastDay) { lastDay = e.on_date; dh = '<p class="ev-date">' + esc(fmt(e.on_date, true, e.on_date.slice(0, 4) !== td.slice(0, 4))) + (e.on_date === td ? ' · Today' : e.on_date === addDays(td, 1) ? ' · Tomorrow' : '') + '</p>'; }
        if (H.form && H.form.id === e.id) return dh;
        var who = e.visible_to && e.visible_to.length ? '<p class="ev-vis">🔒 Only ' + esc(evWho(e)) + '</p>' : '';
        var by = 'Added by ' + sgWho(e.created_name, e.created_by) + (e.updated_at ? ' · edited by ' + sgWho(e.updated_name, e.updated_by) + ', ' + sgWhen(e.updated_at) : '');
        return dh + '<div class="ev-item" data-id="' + e.id + '"><div class="ev-b"><div class="ev-ti"><b>' + esc(e.title) + '</b></div>' +
          (e.details ? '<p class="ev-de">' + esc(e.details) + '</p>' : '') + who + '<div class="ev-ft"><p class="sub">' + esc(by) + '</p>' +
          '<div class="ev-act" data-act="' + e.id + '"><button type="button" class="iconbtn" data-eved>Edit</button><button type="button" class="iconbtn ev-del" data-evdel>Delete</button></div></div></div></div>';
      }).join('');
      box.innerHTML = '<div class="ev-top"><h3>Calendar</h3><span class="sub">Tasks for everyone, or only the people picked · anyone can add, edit and delete</span></div>' +
        '<div class="ev-wrap"><div class="ev-cal">' + grid + '</div><div class="ev-list">' + head + form + (items || (H.form ? '' : '<p class="empty ev-none">' + (H.sel ? 'No tasks on this day.' : 'No upcoming tasks. Add the first one.') + '</p>')) + soonH + '</div></div>';
      bindCal(td);
    }, function (e) {
      if (g !== calGen || !$('h-cal')) return;
      if (/pilot_events|schema cache|does not exist/i.test(String(e && e.message || e))) { box.innerHTML = '<div class="ev-top"><h3>Calendar</h3></div><div class="warn">⚠ The calendar needs one setup step: the Admin runs section 20 of the latest pilots.sql in Supabase, then refreshes this page.</div>'; return; }
      box.innerHTML = '<div class="ev-top"><h3>Calendar</h3></div><p class="err">' + esc(friendly(e)) + '</p>';
    });
  }
  function evForm(f, td) {
    var e = f.id ? (S.hcEv || []).filter(function (x) { return x.id === f.id; })[0] || {} : {};
    var d = e.on_date || f.date || td;
    return '<form class="ev-form" id="ev-f" novalidate><h4>' + (f.id ? 'Edit task' : 'Add a task') + '</h4>' +
      '<label for="ev-ti">Task</label><input id="ev-ti" maxlength="200" value="' + esc(e.title || '') + '" placeholder="e.g. Coach 1137 insurance renewal">' +
      '<label for="ev-d">Date</label><input id="ev-d" type="date" class="ev-dt" value="' + d + '">' +
      '<label for="ev-de">Notes (optional)</label><textarea id="ev-de" rows="2" maxlength="2000" placeholder="Details, who will do it">' + esc(e.details || '') + '</textarea>' +
      evVisH(e) +
      '<div class="row" style="margin:10px 0 0"><button class="btn" id="ev-save">' + (f.id ? 'Save changes' : 'Add task') + '</button><button type="button" class="iconbtn" data-evx>Cancel</button></div><p class="err" id="ev-err" role="alert"></p></form>';
  }
  // "Who can see this task?": everyone (default) or only the people ticked. Whoever added a task and the Admin always see it.
  function evName(em) { var p = (S.hcPeople || []).filter(function (x) { return x.email === em; })[0]; return em === S.email ? 'you' : p && (p.full_name || '').trim() ? p.full_name.trim() : String(em || '').split('@')[0]; }
  function evWho(e) { var l = [e.created_by].concat(e.visible_to || []).filter(function (x, i, a) { return x && a.indexOf(x) === i; }); l.sort(function (a, b) { return a === S.email ? -1 : b === S.email ? 1 : 0; }); return l.map(evName).join(', ').replace(/^you\b/, 'you'); }
  function evVisH(e) {
    var some = !!(e.visible_to && e.visible_to.length), owner = e.created_by || S.email, ppl = (S.hcPeople || []).filter(function (p) { return p.email !== owner; });
    return '<fieldset class="ev-vf"><legend>Who can see this task?</legend><div class="ev-kind">' +
      '<label><input type="radio" name="ev-v" value="all"' + (some ? '' : ' checked') + '> Everyone</label><label><input type="radio" name="ev-v" value="some"' + (some ? ' checked' : '') + '> Only people I pick</label></div>' +
      '<div class="ev-ppl" id="ev-ppl"' + (some ? '' : ' hidden') + '>' + (ppl.length ? ppl.map(function (p) {
        return '<label><input type="checkbox" data-evp value="' + esc(p.email) + '"' + (some && e.visible_to.indexOf(p.email) >= 0 ? ' checked' : '') + '> <span>' + esc((p.full_name || '').trim() || p.email) + (p.email === S.email ? ' (you)' : '') + '<small>' + esc(roleName(p.role)) + '</small></span></label>';
      }).join('') : '<p class="sub">No one else can sign in yet.</p>') +
      '</div><p class="sub ev-vn" id="ev-vn"' + (some ? '' : ' hidden') + '>' + (owner === S.email ? 'You' : esc(evName(owner)) + ' (who added it)') + ' and the Admin always see it.</p></fieldset>';
  }
  function bindCal(td) {
    var box = $('h-cal'), H = S.hc;
    function redraw() { S.dirty = false; homeCal(); }
    box.querySelectorAll('[data-evm]').forEach(function (b) { b.onclick = function () { H.view = +b.dataset.evm ? addMonths(H.view, +b.dataset.evm) : monthStart(td); if (!+b.dataset.evm) H.sel = td; redraw(); }; });
    box.querySelectorAll('[data-evd]').forEach(function (b) { b.onclick = function () { H.sel = H.sel === b.dataset.evd ? null : b.dataset.evd; if (H.form && !H.form.id) H.form.date = H.sel; redraw(); }; });
    box.querySelectorAll('[data-evup]').forEach(function (up) { up.onclick = function () { H.sel = null; H.form = null; redraw(); }; });
    box.querySelectorAll('[data-evgo]').forEach(function (b) { b.onclick = function () { H.sel = b.dataset.evgo; H.view = monthStart(H.sel); if (H.form && !H.form.id) H.form.date = H.sel; redraw(); }; });
    var add = box.querySelector('[data-evadd]'); if (add) add.onclick = function () { H.form = { date: H.sel && H.sel >= td ? H.sel : H.sel || td }; homeCal(); };
    box.querySelectorAll('[data-eved]').forEach(function (b) { b.onclick = function () { H.form = { id: +b.closest('[data-act]').dataset.act }; homeCal(); }; });
    box.querySelectorAll('[data-evdel]').forEach(function (b) { b.onclick = function () {
      var act = b.closest('[data-act]'), id = +act.dataset.act;
      act.innerHTML = '<span class="ev-q">Delete this task for everyone?</span><button type="button" class="btn sm red" data-yes>Yes, delete</button><button type="button" class="iconbtn" data-no>Cancel</button>';
      act.querySelector('[data-no]').onclick = function () { homeCal(); };
      act.querySelector('[data-yes]').onclick = function () { var me = this; me.disabled = true;
        q(sb.from('pilot_events').delete().eq('id', id).select()).then(function (r) { if (!r || !r.length) throw new Error('permission denied'); toast('Task deleted'); if (H.form && H.form.id === id) H.form = null; redraw(); })
          .catch(function (er) { me.disabled = false; toast(friendly(er), true); }); };
    }; });
    var f = $('ev-f'); if (!f) return;
    if (!H.form.id) $('ev-ti').focus();
    f.querySelectorAll('input[name="ev-v"]').forEach(function (r) { r.onchange = function () { $('ev-ppl').hidden = $('ev-vn').hidden = f.querySelector('input[name="ev-v"]:checked').value !== 'some'; }; });
    box.querySelector('[data-evx]').onclick = function () { H.form = null; redraw(); };
    f.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var ti = $('ev-ti').value.trim().replace(/\s+/g, ' '), d = $('ev-d').value, err = $('ev-err'), b = $('ev-save');
      if (ti.length < 2) { err.textContent = 'Write what the task is.'; $('ev-ti').focus(); return; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { err.textContent = 'Pick a date.'; $('ev-d').focus(); return; }
      var only = (f.querySelector('input[name="ev-v"]:checked') || {}).value === 'some', picked = [].map.call(f.querySelectorAll('[data-evp]:checked'), function (c) { return c.value; });
      if (only && !picked.length) { err.textContent = 'Tick at least one person, or choose Everyone.'; return; }
      var row = { on_date: d, title: ti, details: $('ev-de').value.trim() || null, visible_to: only ? picked : null }, id = H.form.id;
      var cur = id ? (S.hcEv || []).filter(function (x) { return x.id === id; })[0] || {} : {}, stillMine = !only || S.admin || cur.created_by === S.email || picked.indexOf(S.email) >= 0;
      b.disabled = true; err.textContent = '';
      q(id ? sb.from('pilot_events').update(row).eq('id', id).select() : sb.from('pilot_events').insert(row).select()).then(function (r) {
        if ((!r || !r.length) && !(id && !stillMine)) throw new Error('permission denied');
        toast(id ? 'Task updated' : 'Task added for ' + fmt(d, true, false));
        H.form = null; H.sel = d; H.view = monthStart(d); redraw();
      }).catch(function (er) { b.disabled = false; err.textContent = friendly(er); });
    });
  }
  // ---------- menu: grouped dropdowns on desktop, ☰ menu on phones ----------
  function navClose() {
    document.querySelectorAll('#tabs .grp.open').forEach(function (g) { g.classList.remove('open'); g.querySelector('.gb').setAttribute('aria-expanded', 'false'); });
    document.body.classList.remove('navopen'); $('nav-btn').setAttribute('aria-expanded', 'false');
  }
  function navSync() {
    navClose();
    var on = document.querySelector('#tabs a.on'), g = on && on.closest('.grp');
    document.querySelectorAll('#tabs .grp').forEach(function (x) { x.classList.toggle('on', x === g); });
    $('nav-cur').textContent = on ? on.firstChild.textContent : 'Home';
    $('nav-grp').textContent = g ? g.querySelector('.gb').firstChild.textContent : '';
  }
  (function () {
    var tabs = $('tabs');
    $('nav-btn').onclick = function () { var o = !document.body.classList.contains('navopen'); navClose(); document.body.classList.toggle('navopen', o); this.setAttribute('aria-expanded', String(o)); };
    tabs.addEventListener('click', function (e) {
      var gb = e.target.closest('.gb');
      if (gb) { var g = gb.parentNode, o = !g.classList.contains('open'); document.querySelectorAll('#tabs .grp.open').forEach(function (x) { if (x !== g) { x.classList.remove('open'); x.querySelector('.gb').setAttribute('aria-expanded', 'false'); } }); g.classList.toggle('open', o); gb.setAttribute('aria-expanded', String(o)); return; }
      if (e.target.closest('.dd a')) navClose();
    });
    document.addEventListener('click', function (e) { if (!e.target.closest('#tabs')) navClose(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') navClose(); });
  })();
  function kpi(n, l, sub) { return '<div class="card kpi"><div class="n">' + n + '</div><div class="l">' + esc(l) + '</div>' + (sub ? '<small class="ksub">' + esc(sub) + '</small>' : '') + '</div>'; }
  function opts(list, val, label, empty) {
    return (empty != null ? '<option value="">' + esc(empty) + '</option>' : '') + list.map(function (x) { return '<option value="' + x.id + '"' + (String(x.id) === String(val) ? ' selected' : '') + '>' + esc(label(x)) + '</option>'; }).join('');
  }
  function svcLabel(v) { return hhmm(v.dep_time) + ' · ' + route(v); }
  function depOf(t) { return t.dep_time || (V(t.service_id) || {}).dep_time || ''; }
  // Each trip keeps the service number and route it was entered with, so later edits to a service don't rewrite old trips.
  function tripRoute(t) { return t.origin ? t.origin + ' → ' + t.destination : route(V(t.service_id)); }
  function tripCode(t) { return t.service_code || (V(t.service_id) || {}).code || ''; }
  // Occupancy and ASP. Seats come from the trip (kept at entry) or, for older trips, the coach's No. of Seats.
  //   Occupancy = (seats - seats left over) / seats      ASP = collection / (seats - seats left over)
  function seatsOf(t) { return t.seats || (C(t.coach_id) || {}).seats || null; }
  function occ(t) {
    var s = seatsOf(t); if (!s || t.seats_left == null) return null;
    var sold = Math.max(0, s - t.seats_left);
    return { seats: s, sold: sold, pct: sold / s * 100, asp: t.collection != null && sold > 0 ? Number(t.collection) / sold : null };
  }
  function occSum(list) {
    var seats = 0, sold = 0, col = 0, aCol = 0, aSold = 0, n = 0, nc = 0;
    list.forEach(function (t) {
      var o = occ(t);
      if (t.collection != null) { col += Number(t.collection); nc++; }
      if (o) { seats += o.seats; sold += o.sold; n++; if (t.collection != null) { aCol += Number(t.collection); aSold += o.sold; } }
    });
    return { n: n, nc: nc, seats: seats, sold: sold, pct: seats ? sold / seats * 100 : null, col: col, asp: aSold ? aCol / aSold : null };
  }
  function pctS(x) { return x == null ? '—' : Math.round(x) + '%'; }
  function inr2(n) { return n == null ? '—' : '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 }); }
  function tripLabel(t) { return hhmm(depOf(t)) + ' · ' + tripRoute(t); }
  // Odometer: km for a trip = ending reading - starting reading (both needed).
  function odoKm(t) { return t.odo_start != null && t.odo_end != null ? Number(t.odo_end) - Number(t.odo_start) : null; }
  function kmS(n) { return n == null ? '—' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 1 }); }
  function odoNum(v) { v = String(v == null ? '' : v).replace(/[,\s]/g, ''); return v === '' ? null : Number(v); }
  // Checks a pair of readings typed in. Returns an error message, or '' when fine.
  function odoErr(a, b) {
    if (a != null && !(a >= 0 && a < 1e8)) return 'Enter the starting reading in km (numbers only).';
    if (b != null && !(b >= 0 && b < 1e8)) return 'Enter the ending reading in km (numbers only).';
    if (b != null && a == null) return 'Enter the starting reading too.';
    if (a != null && b != null && b < a) return 'Odometer Reading (Trip Ending) must be equal to or more than the starting reading (' + kmS(a) + ').';
    return '';
  }
  // The latest ending reading of this coach before the given date and departure (for the "Use it" hint on Add a trip).
  function lastOdo(cid, d, dep, exclId) {
    if (!cid || !d) return Promise.resolve(null);
    return q(sb.from('trips').select('id,travel_date,dep_time,origin,destination,service_id,coach_id,odo_start,odo_end').eq('coach_id', cid).lte('travel_date', d).order('travel_date', { ascending: false }).order('dep_time', { ascending: false }).limit(12)).then(function (r) {
      r = r.filter(function (x) { return x.id !== exclId && (x.travel_date < d || (dep && hhmm(x.dep_time) < hhmm(dep))) && (x.odo_end != null || x.odo_start != null); });
      return r[0] || null;
    }, function () { return null; });
  }
  function edited() { return ''; } // "Edited (N)" tag removed at user request (2026-11-30)
  function after(p, msg, errEl) { return q(p).then(function (r) { if (r && Array.isArray(r) && !r.length) throw new Error('permission denied'); return loadRef(); }).then(function () { toast(msg); route_(); }).catch(function (e) { if (errEl) $(errEl).textContent = friendly(e); else toast(friendly(e), true); }); }
  var FIELD = { travel_date: 'Date', service_id: 'Service', coach_id: 'Coach', pilot1_id: 'Pilot 1', pilot2_id: 'Pilot 2', status: 'Status', dep_time: 'Departure', actual_dep: 'Actual departure',
    actual_arr: 'Actual arrival', remarks: 'Remarks', full_name: 'Name', phone: 'Mobile', weekly_rate: 'Per trip · weekly', monthly_rate: 'Per trip · monthly', active: 'Active', notes: 'Notes', reg_no: 'Coach number', mobile: 'Mobile', code: 'Service number', origin: 'From', destination: 'To',
    seats: 'No. of Seats', seats_left: 'Seats left over', collection: 'Collection', odo_start: 'Odometer (trip starting)', odo_end: 'Odometer (trip ending)' };
  function fval(k, v) {
    if (v == null || v === '') return '(blank)';
    if (k === 'service_id') { var x = V(v); return x ? svcLabel(x) : '#' + v; }
    if (k === 'coach_id') { var c = C(v); return c ? c.reg_no : '#' + v; }
    if (k === 'pilot1_id' || k === 'pilot2_id') return pname(v);
    if (/time|_dep|_arr/.test(k)) return hhmm(v);
    if (k === 'travel_date') return fmt(v, true, true);
    if (k === 'active') return v ? 'Yes' : 'No';
    if (k === 'collection') return inr(v);
    return String(v);
  }
  function history(table, id, el) {
    return q(sb.from('pilot_change_log').select('*').eq('table_name', table).eq('row_id', id).order('changed_at', { ascending: false })).then(function (r) {
      if (!r.length) { el.innerHTML = ''; return; }
      el.innerHTML = '<div class="card"><h3>Change history (' + r.length + ' edit' + (r.length > 1 ? 's' : '') + ')</h3><div class="scroll"><table><tr><th>When</th><th>By</th><th>What changed</th></tr>' + r.map(function (h) {
        var d = new Date(h.changed_at), when = d.getDate() + ' ' + MON[d.getMonth()] + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
        var what = Object.keys(h.new_values || {}).filter(function (k) { return FIELD[k] && !(table === 'trips' && (k === 'origin' || k === 'destination') && (h.old_values || {})[k] == null); }).map(function (k) { return '<b>' + esc(FIELD[k]) + '</b>: ' + esc(fval(k, (h.old_values || {})[k])) + ' → ' + esc(fval(k, h.new_values[k])); }).join('<br>');
        return '<tr><td>' + esc(when) + '</td><td>' + esc(h.changed_by) + '</td><td style="white-space:normal">' + (what || '—') + '</td></tr>';
      }).join('') + '</table></div></div>';
    }).catch(function () { el.innerHTML = ''; });
  }
  // "+ Add new…" inside a dropdown: shows a small form right under it.
  var NEW = '__new';
  function withNew(html, label) { return html + '<option value="' + NEW + '">+ Add new ' + label + '…</option>'; }
  function inlineAdd(sel, kind, onAdded) {
    var prev = sel.dataset.prev || '';
    sel.addEventListener('focus', function () { if (sel.value !== NEW) sel.dataset.prev = sel.value; });
    sel.addEventListener('change', function () {
      var box = sel.parentNode.querySelector('.addbox'); if (box) box.remove();
      if (sel.value !== NEW) { sel.dataset.prev = sel.value; return; }
      box = document.createElement('div'); box.className = 'addbox';
      var f = kind === 'pilot' ? '<input data-k="full_name" placeholder="Full name"><input data-k="phone" inputmode="tel" placeholder="Mobile (optional)"><label class="fl">Per trip · paid weekly (₹)<input data-k="weekly_rate" inputmode="decimal" value="' + Number(S.settings.weekly_rate) + '"></label><label class="fl">Per trip · paid monthly (₹)<input data-k="monthly_rate" inputmode="decimal" value="' + Number(S.settings.monthly_rate) + '"></label>'
        : kind === 'coach' ? '<input data-k="reg_no" placeholder="AP39 WV 1147">'
        : kind === 'station' ? '<input data-k="name" placeholder="Station name, e.g. Kodad"><input data-k="place" placeholder="Place, e.g. Suryapet, NH 65">'
        : '<input data-k="dep_time" type="time" aria-label="Departs"><input data-k="origin" placeholder="From"><input data-k="destination" placeholder="To"><input data-k="code" placeholder="Service no. e.g. EVGO-0415-GNT--HYB">';
      box.innerHTML = f + '<div><button type="button" class="btn sm" data-a="add">Add</button> <button type="button" class="linkbtn" data-a="x">Cancel</button></div><p class="err"></p>';
      sel.parentNode.appendChild(box); box.querySelector('input').focus();
      box.querySelector('[data-a=x]').onclick = function () { box.remove(); sel.value = sel.dataset.prev || ''; sel.dispatchEvent(new Event('change')); };
      box.querySelector('[data-a=add]').onclick = function () {
        var row = {}; box.querySelectorAll('[data-k]').forEach(function (i) { row[i.dataset.k] = i.value.trim(); });
        var table = kind === 'pilot' ? 'pilots' : kind === 'coach' ? 'coaches' : kind === 'station' ? 'charging_stations' : 'services', bad = '';
        if (kind === 'station') { row.name = row.name.replace(/\s+/g, ' '); row.place = row.place || null; if (row.name.length < 2) bad = 'Enter the station name.'; }
        if (kind === 'pilot') { ['weekly_rate', 'monthly_rate'].forEach(function (k) { var n = Number(String(row[k]).replace(/[₹,\s]/g, '')); row[k] = n > 0 ? n : Number(k === 'weekly_rate' ? S.settings.weekly_rate : S.settings.monthly_rate); }); row.full_name = row.full_name.replace(/\s+/g, ' '); row.phone = row.phone.replace(/\D/g, '').replace(/^91(\d{10})$/, '$1') || null; if (row.full_name.length < 2) bad = 'Enter the full name.'; }
        if (kind === 'coach') { row.reg_no = row.reg_no.toUpperCase().replace(/\s+/g, ' '); if (row.reg_no.length < 4) bad = 'Enter the coach number.'; }
        if (kind === 'service') { row.code = row.code.toUpperCase(); if (!row.dep_time || !row.origin || !row.destination || !row.code) bad = 'Fill in time, from, to and service number.'; }
        if (bad) { box.querySelector('.err').textContent = bad; return; }
        q(sb.from(table).insert(row).select()).then(function (r) { return loadRef().then(function () { box.remove(); toast('Added'); onAdded(r[0].id); }); })
          .catch(function (e) { box.querySelector('.err').textContent = /duplicate|_uq|unique/i.test(e.message) ? 'That already exists. Pick it from the list.' : friendly(e); });
      };
    });
  }

  // ---------- Trip Register ----------
  function vTrips() {
    var ws = S.reg.from, we = S.reg.to;
    return fresh(Promise.all([loadTrips(ws, we), loadItems(ws, we)]).then(function (rr) { return loadCharges(rr[0]).then(function (ch) { rr.push(ch); return rr; }); })).then(function (rr) {
      var all = rr[0], paid = paidSet(rr[1]), CH = rr[2], EN = !S.noEnergy;
      var tu = function (t) { return (CH[t.id] || []).reduce(function (n, c) { return n + Number(c.units); }, 0); };
      sortTrips(all);
      var f = S.filt, list = all.filter(function (t) {
        var has = function (l, v) { return l.indexOf(String(v)) >= 0; };
        return (!f.coach.length || has(f.coach, t.coach_id)) && (!f.svc.length || has(f.svc, t.service_id)) &&
          (!f.pilot.length || has(f.pilot, t.pilot1_id) || has(f.pilot, t.pilot2_id));
      });
      var done = list.filter(function (t) { return t.status === 'completed'; });
      var people = {}; done.forEach(function (t) { people[t.pilot1_id] = 1; if (t.pilot2_id) people[t.pilot2_id] = 1; });
      var coaches = {}; done.forEach(function (t) { coaches[t.coach_id] = 1; });
      var lk = Object.keys(paid).length;
      var h = '<div class="row"><h2>Trip Register</h2><span class="sp"></span>' +
        rangeBar('rg', ws, we) + '</div>' +
        '<div class="row">' + msel('coach', S.coaches, f.coach, function (c) { return c.reg_no; }, 'All coaches', 'coaches') +
        msel('svc', S.services, f.svc, svcLabel, 'All services', 'services') +
        msel('pilot', S.pilots, f.pilot, function (p) { return p.full_name; }, 'All pilots', 'pilots') + (f.coach.length + f.svc.length + f.pilot.length ? '<button type="button" class="linkbtn" id="fl-clear">Clear filters</button>' : '') + '<span class="sp"></span>' +
        '<button class="btn g" id="dl"' + (list.length ? '' : ' disabled title="No trips to download"') + '>Download Excel</button><button class="btn g" id="tr-pdf"' + (list.length ? '' : ' disabled title="No trips to download"') + '>Download PDF</button>' + (S.ro ? '' : '<a class="btn" href="#add">+ Add trip</a>') + '</div>' +
        (lk ? '<div class="lock">✓ Some trips in these dates are already paid, so they can\'t be changed (shown as Paid).</div>' : '') +
        '<div class="grid k4">' + kpi(done.length, 'Trips done') + kpi(Object.keys(coaches).length, 'Coaches used') + kpi(Object.keys(people).length, 'Pilots worked') + (EN ? kpi(units(list.reduce(function (n, t) { return n + tu(t); }, 0)), 'Units charged (kWh)') : kpi(done.reduce(function (n, t) { return n + (t.pilot2_id ? 2 : 1); }, 0), 'Pilot trips (paid per trip)')) + '</div>' +
        (function (o) { return '<div class="grid k3">' + kpi(pctS(o.pct), 'Occupancy' + (o.n ? ' · ' + o.sold.toLocaleString('en-IN') + ' of ' + o.seats.toLocaleString('en-IN') + ' seats sold' : '')) + kpi(o.nc ? inr2(o.col) : '—', 'Collection' + (o.nc ? ' · ' + o.nc + ' trip' + (o.nc > 1 ? 's' : '') : '')) + kpi(inr2(o.asp), 'ASP (average selling price) · Including Commission and GST') + '</div>'; })(occSum(done));
      var odoDue = list.filter(function (t) { return t.odo_start != null && t.odo_end == null; }).length;
      if (odoDue) h += '<div class="lock odue">⏱ ' + odoDue + ' trip' + (odoDue > 1 ? 's are' : ' is') + ' waiting for the ending odometer reading.' + (S.ro ? '' : ' Use <b>+ Ending reading</b> on the trip.') + '</div>';
      if (!list.length) h += '<div class="card"><p class="empty">' + (all.length ? 'No trips match these filters in these dates. <a href="#trips" id="fl-clear2">Clear filters</a>' : 'No trips in these dates yet.' + (S.ro ? '' : ' Use <a href="#add">Trips</a> to add one.')) + '</p></div>';
      else {
        var A = S.admin, del = A ? list.filter(function (t) { return !paid[t.id]; }) : [];
        if (A) h += '<div class="row bulk"><label class="chk"><input type="checkbox" id="tr-all"' + (del.length ? '' : ' disabled') + '> Tick all ' + del.length + ' trip' + (del.length === 1 ? '' : 's') + ' shown</label><span class="sp"></span><span class="sub">Admins only</span>' +
          '<button class="btn red sm" id="tr-del" disabled>Delete ticked trips</button></div>';
        h += '<div class="card scroll"><table><tr>' + (A ? '<th></th>' : '') + '<th>Dep</th><th>Route</th><th>Service no.</th><th>Coach</th><th>Pilot 1</th><th>Pilot 2</th><th class="r">Occupancy</th><th class="r">Collection · ASP<div class="thn">ASP Including Commission and GST</div></th><th class="r">Odometer<div class="thn">km for the trip</div></th>' + (EN ? '<th class="r">Units charged</th>' : '') + '<th></th><th></th></tr>';
        var last = '';
        list.forEach(function (t) {
          if (t.travel_date !== last) {
            last = t.travel_date;
            var n = list.filter(function (x) { return x.travel_date === last; }).length;
            h += '<tr class="day"><td colspan="' + (11 + (A ? 1 : 0) + (EN ? 1 : 0)) + '">' + esc(fmt(last, true, true)) + ' · ' + n + ' trip' + (n > 1 ? 's' : '') + '</td></tr>';
          }
          var v = V(t.service_id) || {}, c = C(t.coach_id) || {};
          h += '<tr class="' + (t.status === 'cancelled' ? 'cancel' : '') + '">' + (A ? '<td class="c">' + (paid[t.id] ? '' : '<input type="checkbox" class="tr-pick" data-id="' + t.id + '" aria-label="Tick this trip">') + '</td>' : '') + '<td class="svc">' + hhmm(depOf(t)) + '</td><td>' + esc(tripRoute(t)) + (t.remarks ? '<div class="sub">' + esc(t.remarks) + '</div>' : '') + '</td><td class="sub">' + esc(tripCode(t)) + '</td><td>' + esc(c.reg_no) +
            '</td><td><span class="seat s1">1</span>' + esc(pname(t.pilot1_id)) + '</td><td>' + (t.pilot2_id ? '<span class="seat s2">2</span>' + esc(pname(t.pilot2_id)) : '<span class="sub">—</span>') + '</td>' + occCells(t) + odoCell(t) + (EN ? '<td class="r units">' + (CH[t.id] ? '<b>' + units(tu(t)) + '</b><div class="sub">' + CH[t.id].map(function (c) { return esc((ST(c.station_id) || {}).name || '?') + ' ' + units(c.units); }).join(' · ') + '</div>' : '') +
              '<button type="button" class="iconbtn chg" data-chg="' + t.id + '">⚡ ' + (CH[t.id] ? 'Charging' : '+ Add charging') + '</button></td>' : '') +
            '<td>' + (t.status === 'cancelled' ? '<span class="tag t-bad">Cancelled</span>' : '') + edited(t.edit_count, '#add/' + t.id) +
            '</td><td>' + (paid[t.id] ? '<span class="tag t-ok">Paid</span>' : '<a class="iconbtn" href="#add/' + t.id + '">Edit</a>' + (A ? ' <button class="iconbtn del" data-deltrip="' + t.id + '">Delete</button>' : '')) + '</td></tr>';
        });
        h += '</table></div>';
      }
      // Odometer: km for the trip with the two readings; the ending reading is added here after the trip (inline box).
      function odoCell(t) {
        var k = odoKm(t), can = !S.ro && !paid[t.id], h = '';
        if (k != null) h = '<b>' + kmS(k) + ' km</b><div class="sub nw">' + kmS(t.odo_start) + ' → ' + kmS(t.odo_end) + '</div>';
        else if (t.odo_start != null) h = '<div class="sub nw">Start ' + kmS(t.odo_start) + '</div>' + (can ? '' : '<span class="tag t-warn">End pending</span>');
        else if (t.odo_end != null) h = '<div class="sub nw">End ' + kmS(t.odo_end) + '</div>';
        else if (!can) h = '<span class="sub">—</span>';
        if (can) h += '<button type="button" class="iconbtn odo' + (t.odo_start != null && t.odo_end == null ? ' due' : '') + '" data-odo="' + t.id + '">' + (k != null ? 'Odometer' : t.odo_start != null ? '+ Ending reading' : '+ Odometer') + '</button>';
        return '<td class="r odoc">' + h + '</td>';
      }
      function occCells(t) {
        var o = occ(t), add = S.ro || paid[t.id] ? '<span class="sub">—</span>' : '<a class="iconbtn" href="#add/' + t.id + '">+ Add</a>';
        var a = t.seats_left == null ? (seatsOf(t) ? add : '<span class="sub" title="Add No. of Seats for this coach in Coaches &amp; Services">No seats set</span>') :
          o ? '<b>' + pctS(o.pct) + '</b><div class="sub">' + o.sold + ' of ' + o.seats + ' sold</div>' : '<span class="sub">' + t.seats_left + ' left</span>';
        var b = t.collection == null ? (t.seats_left == null ? '' : add) : '<b>' + inr2(t.collection) + '</b>' + (o && o.asp != null ? '<div class="sub">ASP ' + inr2(o.asp) + '</div><div class="thn">incl. Commission &amp; GST</div>' : '');
        return '<td class="r">' + a + '</td><td class="r">' + b + '</td>';
      }
      main.innerHTML = h;
      bindRange('rg', function (f, t) { S.reg = { from: f, to: t }; });
      // Quick "Add charging" on a trip row: station + units, saved straight away (no full edit needed).
      main.querySelectorAll('[data-chg]').forEach(function (b) { b.onclick = function () {
        var tid = +b.dataset.chg, tr = b.closest('tr'), open = tr.nextElementSibling && tr.nextElementSibling.classList.contains('chrow');
        main.querySelectorAll('tr.chrow, tr.odrow').forEach(function (x) { x.remove(); });
        if (open) return;
        var t = all.filter(function (x) { return x.id === tid; })[0], cols = tr.children.length, row = document.createElement('tr'); row.className = 'chrow';
        var have = CH[tid] || [];
        row.innerHTML = '<td colspan="' + cols + '"><div class="chbox"><b>⚡ Charging · ' + esc(tripLabel(t)) + ' · ' + esc((C(t.coach_id) || {}).reg_no || '') + '</b>' +
          (have.length ? '<div class="chhave">' + have.map(function (c) { return '<span class="tag t-info">' + esc((ST(c.station_id) || {}).name || '?') + ' · ' + units(c.units) + ' units <button type="button" class="x" data-rmch="' + c.id + '" aria-label="Remove">✕</button></span>'; }).join(' ') + '</div>' : '') +
          '<div class="chline"><div><select id="qc-st" aria-label="Station"></select></div><div><input id="qc-u" inputmode="decimal" placeholder="Units (kWh)" aria-label="Units charged (kWh)"></div><div><button type="button" class="btn sm" id="qc-save">Add</button> <button type="button" class="linkbtn" id="qc-x">Close</button></div></div><p class="err" id="qc-err"></p></div></td>';
        tr.after(row);
        var sel = $('qc-st'), fillSt = function (v) { sel.innerHTML = withNew(opts(S.stations.filter(function (x) { return x.active; }), null, function (x) { return x.name + (x.place ? ' · ' + x.place : ''); }, 'Choose station'), 'station'); sel.value = v == null ? '' : String(v); sel.dataset.prev = sel.value; };
        fillSt(null); inlineAdd(sel, 'station', function (nid) { fillSt(nid); $('qc-u').focus(); }); sel.focus();
        var redraw = function (msg) { var y = window.scrollY; toast(msg); vTrips().then(function () { window.scrollTo(0, y); var nb = main.querySelector('[data-chg="' + tid + '"]'); if (nb) nb.click(); }); };
        $('qc-x').onclick = function () { row.remove(); };
        $('qc-save').onclick = function () {
          var st = +sel.value || 0, u = Number(String($('qc-u').value).replace(/[,\s]/g, ''));
          if (!st) { $('qc-err').textContent = 'Choose the station.'; return; }
          if (!(u > 0)) { $('qc-err').textContent = 'Enter the units charged.'; return; }
          $('qc-save').disabled = true;
          q(sb.from('trip_charges').insert({ trip_id: tid, station_id: st, units: u }).select()).then(function () { redraw('Charging added'); })
            .catch(function (e) { $('qc-save').disabled = false; $('qc-err').textContent = friendly(e); });
        };
        $('qc-u').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); $('qc-save').click(); } });
        row.querySelectorAll('[data-rmch]').forEach(function (x) { x.onclick = function () {
          if (x.dataset.sure !== '1') { x.dataset.sure = '1'; x.textContent = 'Remove?'; return; }
          q(sb.from('trip_charges').delete().eq('id', +x.dataset.rmch).select()).then(function () { redraw('Removed'); }).catch(function (e) { toast(friendly(e), true); });
        }; });
      }; });
      // Odometer box on a trip row: starting and ending readings (the ending one is usually added here after the trip).
      main.querySelectorAll('[data-odo]').forEach(function (b) { b.onclick = function () {
        var tid = +b.dataset.odo, tr = b.closest('tr'), nx = tr.nextElementSibling, open = nx && nx.classList.contains('odrow');
        main.querySelectorAll('tr.chrow, tr.odrow').forEach(function (x) { x.remove(); });
        if (open) return;
        var t = all.filter(function (x) { return x.id === tid; })[0], row = document.createElement('tr'); row.className = 'odrow';
        var vv = function (x) { return x == null ? '' : Number(x); };
        row.innerHTML = '<td colspan="' + tr.children.length + '"><div class="chbox"><b>Odometer · ' + esc(fmt(t.travel_date, true)) + ' · ' + esc(tripLabel(t)) + ' · ' + esc((C(t.coach_id) || {}).reg_no || '') + '</b>' +
          '<div class="chline odl"><div><label class="fl" for="qo-s">Odometer Reading (Trip Starting)</label><input id="qo-s" type="number" inputmode="decimal" min="0" step="any" value="' + vv(t.odo_start) + '" placeholder="km"></div>' +
          '<div><label class="fl" for="qo-e">Odometer Reading (Trip Ending)</label><input id="qo-e" type="number" inputmode="decimal" min="0" step="any" value="' + vv(t.odo_end) + '" placeholder="km"></div>' +
          '<div class="odb"><button type="button" class="btn sm" id="qo-save">Save</button> <button type="button" class="linkbtn" id="qo-x">Close</button></div></div><p class="hint" id="qo-km"></p><p class="err" id="qo-err"></p></div></td>';
        tr.after(row);
        var sv = $('qo-save'), calc = function () {
          var a = odoNum($('qo-s').value), e = odoNum($('qo-e').value), er = odoErr(a, e), k = !er && a != null && e != null ? e - a : null;
          $('qo-km').innerHTML = k != null ? 'Km for this trip: <b>' + kmS(k) + '</b>' : ''; $('qo-err').textContent = er && e != null ? er : '';
          sv.dataset.sure = ''; sv.textContent = 'Save'; return { a: a, e: e, er: er, k: k };
        };
        $('qo-s').oninput = calc; $('qo-e').oninput = calc; calc();
        (t.odo_start == null ? $('qo-s') : $('qo-e')).focus();
        $('qo-x').onclick = function () { row.remove(); };
        sv.onclick = function () {
          var sure = sv.dataset.sure === '1', r = calc(); if (r.er) { $('qo-err').textContent = r.er; return; }
          if (r.a == null && r.e == null && t.odo_start == null && t.odo_end == null) { $('qo-err').textContent = 'Enter the readings first.'; return; }
          // Unusual distance: ask for a second tap before saving.
          if (r.k != null && (r.k === 0 || r.k > 800) && !sure) { $('qo-err').textContent = 'That is ' + kmS(r.k) + ' km for one trip. Check the readings, then tap again to save.'; sv.dataset.sure = '1'; sv.textContent = 'Yes, ' + kmS(r.k) + ' km is right'; return; }
          sv.disabled = true;
          q(sb.from('trips').update({ odo_start: r.a, odo_end: r.e }).eq('id', tid).select()).then(function (x) {
            if (!x || !x.length) throw new Error('permission denied');
            var y = window.scrollY; toast(r.k != null ? 'Odometer saved · ' + kmS(r.k) + ' km' : 'Odometer saved'); vTrips().then(function () { window.scrollTo(0, y); });
          }).catch(function (e) { sv.disabled = false; $('qo-err').textContent = friendly(e); });
        };
        ['qo-s', 'qo-e'].forEach(function (k) { $(k).addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); sv.click(); } }); });
      }; });
      if ($('tr-del')) {
        // Delete one, several or all ticked trips; always asks to confirm first. Paid trips are never offered.
        var picks = function () { return Array.prototype.map.call(main.querySelectorAll('.tr-pick:checked'), function (c) { return +c.dataset.id; }); };
        var bar = function () { var n = picks().length, b = $('tr-del'); b.disabled = !n; b.dataset.sure = ''; b.classList.remove('sure'); b.textContent = n ? 'Delete ' + n + ' ticked trip' + (n > 1 ? 's' : '') : 'Delete ticked trips'; $('tr-all').checked = n && n === main.querySelectorAll('.tr-pick').length; };
        main.querySelectorAll('.tr-pick').forEach(function (c) { c.onchange = bar; });
        $('tr-all').onchange = function (e) { main.querySelectorAll('.tr-pick').forEach(function (c) { c.checked = e.target.checked; }); bar(); };
        var doDel = function (ids) {
          var tl = list.filter(function (t) { return ids.indexOf(t.id) >= 0; });
          confirmDelete('Delete ' + ids.length + ' trip' + (ids.length > 1 ? 's' : '') + '?', tl.map(tripLine), function () {
            return q(sb.from('trips').delete().in('id', ids).select()).then(function (r) {
              if (!r || !r.length) throw new Error('permission denied');
              toast(r.length + ' trip' + (r.length > 1 ? 's' : '') + ' deleted'); route_();
            });
          });
        };
        $('tr-del').onclick = function () { var ids = picks(); if (ids.length) doDel(ids); };
        main.querySelectorAll('[data-deltrip]').forEach(function (b) { b.onclick = function () { doDel([+b.dataset.deltrip]); }; });
      }
      ['coach', 'svc', 'pilot'].forEach(function (k) { bindMsel(k, function (v) { S.filt[k] = v; route_(); }); });
      ['fl-clear', 'fl-clear2'].forEach(function (id) { if ($(id)) $(id).onclick = function (e) { e.preventDefault(); S.filt = { coach: [], svc: [], pilot: [] }; route_(); }; });
      $('dl').onclick = function () {
        if (!list.length) return;
        var flt = dlFilters('reg').filters;
        var rows = [['Trip Register · ' + rangeLabel(ws, we) + (flt.length ? ' · ' + flt.join(' · ') : '')], [], ['Travel date', 'Day', 'Service no.', 'Departure', 'Route', 'Coach', 'Pilot 1', 'Pilot 1 phone', 'Pilot 2', 'Pilot 2 phone', 'No. of Seats', 'Seats left over', 'Seats sold', 'Occupancy %', 'Collection (Rs)', 'ASP (Rs, Including Commission and GST)', 'Odometer start (km)', 'Odometer end (km)', 'Km', 'Units charged (kWh)', 'Charging stops', 'Remarks', 'Edits']];
        list.forEach(function (t) {
          var v = V(t.service_id) || {}, p1 = P(t.pilot1_id) || {}, p2 = P(t.pilot2_id) || {}, o = occ(t);
          rows.push([t.travel_date, DOW[parse(t.travel_date).getUTCDay()], tripCode(t), hhmm(depOf(t)), tripRoute(t), (C(t.coach_id) || {}).reg_no, p1.full_name, p1.phone, p2.full_name || '', p2.phone || '', seatsOf(t) || '', t.seats_left == null ? '' : t.seats_left, o ? o.sold : '', o ? Math.round(o.pct * 10) / 10 : '', t.collection == null ? '' : Number(t.collection), o && o.asp != null ? Math.round(o.asp * 100) / 100 : '', t.odo_start == null ? '' : Number(t.odo_start), t.odo_end == null ? '' : Number(t.odo_end), odoKm(t) == null ? '' : odoKm(t), tu(t) || '', (CH[t.id] || []).map(function (c) { return ((ST(c.station_id) || {}).name || '?') + ' ' + Number(c.units); }).join('; '), t.remarks || '', t.edit_count || 0]);
        });
        csv('EVGO-trips-' + ws + '-to-' + we + (flt.length ? '-filtered' : '') + '.csv', rows);
      };
      // Trip Register PDF: same dates and filters as on screen.
      $('tr-pdf').onclick = function () {
        if (!list.length) return;
        var nd = Math.round((parse(we) - parse(ws)) / 864e5) + 1, os = occSum(done), ut = list.reduce(function (n, t) { return n + tu(t); }, 0);
        var fl = [];
        if (f.coach.length) fl.push('Coach: ' + f.coach.map(function (id) { return (C(+id) || {}).reg_no; }).join(', '));
        if (f.svc.length) fl.push('Service: ' + f.svc.map(function (id) { var v = V(+id); return v ? svcLabel(v) : ''; }).join(', '));
        if (f.pilot.length) fl.push('Pilot: ' + f.pilot.map(function (id) { return pname(+id); }).join(', '));
        var cols = 10 + (EN ? 1 : 0), n = 0, last = '', kmT = list.reduce(function (s2, t) { var k = odoKm(t); return s2 + (k || 0); }, 0);
        var tb = '<table class="t trr"><tr><th class="n">#</th><th>Dep</th><th>Route · service no.</th><th>Coach</th><th>Pilot 1</th><th>Pilot 2</th><th class="r">Occupancy</th><th class="r">Collection</th><th class="r">ASP<div style="font-size:7.5px;font-weight:500;text-transform:none;letter-spacing:0">incl. Commission &amp; GST</div></th><th class="r">Km</th>' + (EN ? '<th class="r">Units (kWh)</th>' : '') + '</tr>';
        list.forEach(function (t) {
          if (t.travel_date !== last) { last = t.travel_date; var k = list.filter(function (x) { return x.travel_date === last; }).length; tb += '<tr class="dy"><td colspan="' + cols + '">' + esc(fmt(last, true, true)) + ' · ' + k + ' trip' + (k > 1 ? 's' : '') + '</td></tr>'; }
          var o = occ(t);
          tb += '<tr><td class="n">' + (++n) + '</td><td class="nw"><b>' + esc(hhmm(depOf(t))) + '</b></td><td><span class="nw">' + esc(tripRoute(t)) + '</span><div class="m">' + esc(tripCode(t)) + (t.remarks ? ' · ' + esc(t.remarks) : '') + '</div></td><td class="nw">' + esc((C(t.coach_id) || {}).reg_no || '') + '</td><td>' + esc(pname(t.pilot1_id)) + '</td><td>' + (t.pilot2_id ? esc(pname(t.pilot2_id)) : '—') + '</td>' +
            '<td class="r">' + (o ? pctS(o.pct) + '<div class="m">' + o.sold + ' / ' + o.seats + '</div>' : '—') + '</td><td class="r">' + (t.collection != null ? inr2(t.collection) : '—') + '</td><td class="r">' + (o && o.asp != null ? inr2(o.asp) : '—') + '</td><td class="r">' + (odoKm(t) != null ? kmS(odoKm(t)) + '<div class="m">' + kmS(t.odo_start) + '–' + kmS(t.odo_end) + '</div>' : t.odo_start != null ? '<div class="m">Start ' + kmS(t.odo_start) + '</div>' : '—') + '</td>' +
            (EN ? '<td class="r">' + (CH[t.id] ? units(tu(t)) + '<div class="m">' + CH[t.id].map(function (c) { return esc((ST(c.station_id) || {}).name || '?'); }).join(', ') + '</div>' : '—') + '</td>' : '') + '</tr>';
        });
        tb += '<tr class="tot"><td></td><td colspan="5">Total · ' + list.length + ' trip' + (list.length > 1 ? 's' : '') + '</td><td class="r">' + pctS(os.pct) + (os.n ? '<div class="m">' + os.sold + ' / ' + os.seats + '</div>' : '') + '</td><td class="r">' + (os.nc ? inr2(os.col) : '—') + '</td><td class="r">' + inr2(os.asp) + '</td><td class="r">' + (kmT ? kmS(kmT) : '—') + '</td>' + (EN ? '<td class="r">' + units(ut) + '</td>' : '') + '</tr></table>';
        openPdf(function (w, logo) {
          var body = pdfTop(logo, 'Trip Register', rangeLabel(ws, we) + ' (' + nd + ' day' + (nd > 1 ? 's' : '') + ')' + (fl.length ? ' · Filtered' : ''), [['Generated on', genStamp()], ['Prepared by', S.email]]) +
            (fl.length ? '<p class="m" style="margin:10px 0 0">' + esc(fl.join(' · ')) + '</p>' : '') +
            '<div class="kp"><div><span>Trips done</span><b>' + done.length + '</b><i>one-way runs</i></div><div><span>Coaches used</span><b>' + Object.keys(coaches).length + '</b><i>coaches</i></div><div><span>Pilots worked</span><b>' + Object.keys(people).length + '</b><i>' + done.reduce(function (k, t) { return k + (t.pilot2_id ? 2 : 1); }, 0) + ' pilot trips</i></div><div><span>' + (EN ? 'Units charged' : 'Occupancy') + '</span><b>' + (EN ? units(ut) : pctS(os.pct)) + '</b><i>' + (EN ? 'kWh' : 'seats sold ÷ seats') + '</i></div></div>' +
            '<div class="kp kp2"><div><span>Occupancy</span><b>' + pctS(os.pct) + '</b><i>' + (os.n ? os.sold + ' of ' + os.seats + ' seats sold' : 'no seat data') + '</i></div><div><span>Collection</span><b>' + (os.nc ? inr2(os.col) : '—') + '</b><i>' + os.nc + ' trip' + (os.nc === 1 ? '' : 's') + '</i></div><div><span>ASP</span><b>' + inr2(os.asp) + '</b><i>Including Commission and GST</i></div><div><span>Seats left over</span><b>' + (os.n ? os.seats - os.sold : '—') + '</b><i>' + (os.n ? 'on ' + os.n + ' trips' : '') + '</i></div></div>' +
            '<h2>Trips</h2>' + tb +
            '<p class="note">Occupancy = (seats − seats left over) ÷ seats. ASP = collection ÷ seats sold, Including Commission and GST. Units (kWh) as recorded by the Command Center.</p>' +
            pdfSign([['Prepared by', 'Command Center'], ['Checked by', 'Operations'], ['Approved by', 'Authorised signatory']]) +
            '<footer><span>EVGO Private Limited · Trip Register · ' + esc(rangeLabel(ws, we)) + '</span><span>Computer-generated report</span></footer>';
          pdfOut(w, 'EVGO Trip Register ' + ws + ' to ' + we, body);
        });
      };
    });
  }

  // ---------- Add / edit trip ----------
  function vAdd(id) {
    var get = id ? Promise.all([q(sb.from('trips').select('*').eq('id', id)), q(sb.from('pay_items').select('id').eq('trip_id', id)).catch(noItems)]).then(function (r) { if (r[0][0]) r[0][0]._paid = r[1].length > 0; return r[0][0]; }) : Promise.resolve(null);
    return fresh(get).then(function (t) {
      if (id && !t) { main.innerHTML = '<div class="card"><p>Trip not found.</p></div>'; return; }
      t = t || { travel_date: S.lastDate || today(), status: 'completed' };
      var act = function (l) { return l.filter(function (x) { return x.active || (t && (x.id === t.pilot1_id || x.id === t.pilot2_id || x.id === t.coach_id || x.id === t.service_id)); }); };
      main.innerHTML = '<div class="row"><h2>' + (id ? 'Edit trip' : 'Trips: add a trip') + '</h2><span class="sp"></span><a class="btn g" href="#trips">See trip register</a></div><div class="card"><form id="tf" class="form" novalidate>' +
        '<div><label for="t-date">Travel date</label><input id="t-date" type="date" value="' + t.travel_date + '" required></div>' +
        '<div><label for="t-svc">Service (route)</label><select id="t-svc" required></select><div class="hint" id="t-code"></div></div>' +
        '<div><label for="t-coach">Coach</label><select id="t-coach" required></select></div>' +
        '<div><label for="t-p1">Pilot 1</label><select id="t-p1" required></select></div>' +
        '<div><label for="t-p2">Pilot 2</label><select id="t-p2"></select></div>' +
        '<div><label for="t-left">Seats left over</label><input id="t-left" type="number" inputmode="numeric" min="0" step="1" placeholder="e.g. 6" value="' + (t.seats_left == null ? '' : t.seats_left) + '"><div class="hint" id="t-seats"></div></div>' +
        '<div><label for="t-col">Collection (₹)</label><input id="t-col" type="number" inputmode="decimal" min="0" step="any" placeholder="e.g. 12600" value="' + (t.collection == null ? '' : Number(t.collection)) + '"></div>' +
        '<div><label for="t-odo1">Odometer Reading (Trip Starting)</label><input id="t-odo1" type="number" inputmode="decimal" min="0" step="any" placeholder="km, e.g. 125430" value="' + (t.odo_start == null ? '' : Number(t.odo_start)) + '"><div class="hint" id="t-odoh"></div></div>' +
        (id ? '<div><label for="t-odo2">Odometer Reading (Trip Ending)</label><input id="t-odo2" type="number" inputmode="decimal" min="0" step="any" placeholder="km, after the trip" value="' + (t.odo_end == null ? '' : Number(t.odo_end)) + '"><div class="hint" id="t-odoh2"></div></div>' : '') +
        '<div class="full"><label for="t-rem">Remarks</label><input id="t-rem" maxlength="200" value="' + esc(t.remarks || '') + '"></div>' +
        '<div class="full" id="t-check"></div>' +
        '<div class="full"><button class="btn" id="t-save">' + (id ? 'Save changes' : 'Save trip') + '</button> ' +
        (id ? '<a class="btn g" href="#trips">Back</a>' + (S.admin ? ' <button type="button" class="btn red" id="t-del">Delete trip</button>' : '') : '<button type="button" class="btn g" id="t-save2">Save and add another</button>') +
        '<p class="err" id="t-err" role="alert"></p></div></form></div>' +
        (id ? '<p class="sub">Entered by ' + esc(t.created_by || '—') + (t.updated_by ? ' · last changed by ' + esc(t.updated_by) : '') + edited(t.edit_count) + '</p><div id="t-hist"></div>' : '');
      var SEL = {
        't-svc': function () { return withNew(opts(act(S.services), null, svcLabel, 'Choose service'), 'service'); },
        't-coach': function () { return withNew(opts(act(S.coaches), null, function (c) { return c.reg_no; }, 'Choose coach'), 'coach'); },
        't-p1': function () { return withNew(opts(act(S.pilots), null, function (p) { return p.full_name; }, 'Choose pilot'), 'pilot'); },
        't-p2': function () { return withNew(opts(act(S.pilots), null, function (p) { return p.full_name; }, 'No second pilot'), 'pilot'); }
      };
      function fill(k, val) { var el = $(k); el.innerHTML = SEL[k](); el.value = val == null ? '' : String(val); if (el.value !== String(val == null ? '' : val)) el.value = ''; el.dataset.prev = el.value; }
      fill('t-svc', t.service_id); fill('t-coach', t.coach_id); fill('t-p1', t.pilot1_id); fill('t-p2', t.pilot2_id);
      [['t-svc', 'service'], ['t-coach', 'coach'], ['t-p1', 'pilot'], ['t-p2', 'pilot']].forEach(function (x) {
        inlineAdd($(x[0]), x[1], function (newId) {
          if (x[1] === 'pilot') { var o1 = $('t-p1').value, o2 = $('t-p2').value; fill('t-p1', x[0] === 't-p1' ? newId : o1 === NEW ? '' : o1); fill('t-p2', x[0] === 't-p2' ? newId : o2 === NEW ? '' : o2); }
          else fill(x[0], newId);
          $(x[0]).dispatchEvent(new Event('change'));
        });
      });
      if (id) history('trips', t.id, $('t-hist'));
      var dayTrips = [], dayFor = '';
      function check() {
        var v = V(+$('t-svc').value); $('t-code').textContent = v ? 'Departs ' + hhmm(v.dep_time) + ' · Service no. ' + v.code : '';
        var d = $('t-date').value; if (!d) return;
        var go = d === dayFor ? Promise.resolve(dayTrips) : loadTrips(addDays(d, -1), addDays(d, 1)).then(function (r) { dayFor = d; dayTrips = r; return r; });
        go.then(function (r) {
          var msgs = [], p1 = +$('t-p1').value, p2 = +$('t-p2').value;
          if (p1 && p1 === p2) msgs.push('Pilot 1 and Pilot 2 are the same person.');
          [p1, p2].forEach(function (pid) {
            if (!pid) return;
            var other = r.filter(function (x) { return x.id !== t.id && x.travel_date === d && x.status === 'completed' && (x.pilot1_id === pid || x.pilot2_id === pid); });
            if (other.length) msgs.push(esc(pname(pid)) + ' already has ' + other.length + ' trip' + (other.length > 1 ? 's' : '') + ' on this date: ' + other.map(function (x) { return tripLabel(x); }).map(esc).join(', ') + '.');
          });
          var dup = r.filter(function (x) { return x.id !== t.id && x.travel_date === d && x.service_id === +$('t-svc').value && x.coach_id === +$('t-coach').value; });
          if (dup.length) msgs.push('This service and coach is already entered for this date.');
          if (t._paid) msgs.push('This trip is already paid, so it can\'t be changed. An admin can unlock that payment in Payments first.');
          $('t-check').innerHTML = msgs.length ? '<div class="warn">⚠ ' + msgs.join('<br>⚠ ') + '</div>' : (p1 ? '<span class="okmsg">✓ No clashes found for this date.</span>' : '');
        }).catch(function () {});
      }
      ['t-date', 't-svc', 't-coach', 't-p1', 't-p2'].forEach(function (k) { $(k).addEventListener('change', check); });
      check();
      // Seats for this trip: kept from when it was entered, unless the coach is changed.
      function tripSeats() { var cid = +$('t-coach').value; if (!cid) return null; return id && cid === t.coach_id && t.seats ? t.seats : (C(cid) || {}).seats || null; }
      function num(el) { var v = String($(el).value).replace(/[,\s₹]/g, ''); return v === '' ? null : Number(v); }
      // Only a short hint here; Occupancy and ASP are shown in the Trip Register and the Occupancy & ASP tab.
      function showOcc() {
        var s = tripSeats(), left = num('t-left');
        $('t-seats').innerHTML = !+$('t-coach').value ? 'Choose the coach first.' : !s ? 'No. of Seats not set for this coach.' + (S.admin ? ' Add it in <a href="#lists">Coaches &amp; Services</a>.' : ' Ask an admin to add it.') :
          left != null && (!(left >= 0) || left % 1 || left > s) ? '<span class="err">Must be a whole number from 0 to ' + s + '.</span>' : 'This coach has ' + s + ' seats.';
      }
      ['t-coach', 't-left'].forEach(function (k) { $(k).addEventListener('input', showOcc); $(k).addEventListener('change', showOcc); });
      showOcc();
      // Odometer: shows this coach's last ending reading (tap "Use it" to copy it) and checks what is typed.
      var lastO = null, lastKey = '';
      function showOdo() {
        var cid = +$('t-coach').value, d = $('t-date').value, sv = V(+$('t-svc').value) || {}, key = cid + '|' + d + '|' + (sv.dep_time || '');
        var draw = function () {
          var a = odoNum($('t-odo1').value), b = $('t-odo2') ? odoNum($('t-odo2').value) : null, le = lastO && lastO.odo_end != null ? Number(lastO.odo_end) : null, h = '';
          if (!cid) h = 'Choose the coach to see its last reading.';
          else if (le != null) h = 'Last ending reading for this coach: <b>' + kmS(le) + '</b> (' + esc(fmt(lastO.travel_date, true)) + ' · ' + esc(tripLabel(lastO)) + ').' + (a !== le && !S.ro ? ' <button type="button" class="linkbtn" id="t-odo-use">Use it</button>' : '');
          else if (lastO) h = 'The previous trip of this coach (' + esc(fmt(lastO.travel_date, true)) + ' · ' + esc(tripLabel(lastO)) + ') has no ending reading yet.';
          else h = 'No earlier reading for this coach yet.';
          if (a != null && le != null && a < le) h += '<br><span class="err">This is ' + kmS(le - a) + ' km lower than the last ending reading. Please check.</span>';
          else if (a != null && le != null && a - le > 5) h += '<br><span class="warnt">' + kmS(a - le) + ' km more than the last ending reading (running not on any trip).</span>';
          if (!id) h += '<br>The ending reading is added from the Trip Register after the trip.';
          $('t-odoh').innerHTML = h;
          if ($('t-odo-use')) $('t-odo-use').onclick = function () { $('t-odo1').value = le; S.dirty = true; draw(); };
          if ($('t-odoh2')) { var e = odoErr(a, b), k = a != null && b != null && !e ? b - a : null; $('t-odoh2').innerHTML = e ? '<span class="err">' + esc(e) + '</span>' : k != null ? 'Km for this trip: <b>' + kmS(k) + '</b>' : 'Add this after the trip is over.'; }
        };
        if (key === lastKey) { draw(); return; }
        lastKey = key; lastO = null; draw();
        lastOdo(cid, d, sv.dep_time, t.id).then(function (r) { if (key !== lastKey) return; lastO = r; draw(); });
      }
      ['t-coach', 't-date', 't-svc', 't-odo1', 't-odo2'].forEach(function (k) { if (!$(k)) return; $(k).addEventListener('input', showOdo); $(k).addEventListener('change', showOdo); });
      showOdo();
      function save(again) {
        $('t-err').textContent = '';
        var sv = V(+$('t-svc').value) || {};
        var row = { travel_date: $('t-date').value, dep_time: sv.dep_time || null, service_id: +$('t-svc').value || null,
          service_code: sv.code || null, origin: sv.origin || null, destination: sv.destination || null, coach_id: +$('t-coach').value || null,
          pilot1_id: +$('t-p1').value || null, pilot2_id: +$('t-p2').value || null, status: 'completed', remarks: $('t-rem').value.trim() || null };
        if (!row.travel_date || !row.service_id || !row.coach_id || !row.pilot1_id) { $('t-err').textContent = 'Please fill in date, service, coach and Pilot 1.'; return; }
        if (id && row.service_id === t.service_id && t.service_code) { row.service_code = t.service_code; row.origin = t.origin; row.destination = t.destination; row.dep_time = t.dep_time || row.dep_time; }
        if (row.pilot1_id === row.pilot2_id) { $('t-err').textContent = 'Pilot 1 and Pilot 2 must be different people.'; return; }
        var seats = tripSeats(), left = num('t-left'), col = num('t-col');
        if (left != null && (!(left >= 0) || left % 1 || left > (seats || 200))) { $('t-err').textContent = 'Seats left over must be a whole number from 0 to ' + (seats || 200) + '.'; return; }
        if (col != null && !(col >= 0 && col < 1e8)) { $('t-err').textContent = 'Enter the collection in rupees, or leave it empty.'; return; }
        var o1 = odoNum($('t-odo1').value), o2 = $('t-odo2') ? odoNum($('t-odo2').value) : (t.odo_end == null ? null : Number(t.odo_end)), oe = odoErr(o1, o2);
        if (oe) { $('t-err').textContent = oe; return; }
        if (o1 != null || t.odo_start != null) row.odo_start = o1;
        if ($('t-odo2') && (o2 != null || t.odo_end != null)) row.odo_end = o2;
        // New columns are sent only when used, so trips can still be saved before pilots.sql is updated.
        if (seats && (seats !== t.seats)) row.seats = seats;
        if (left != null || t.seats_left != null) row.seats_left = left;
        if (col != null || t.collection != null) row.collection = col;
        var btns = main.querySelectorAll('button'); btns.forEach(function (b) { b.disabled = true; });
        var op = id ? sb.from('trips').update(row).eq('id', id).select() : sb.from('trips').insert(row).select();
        q(op).then(function (r) {
          if (!r || !r.length) throw new Error('permission denied');
          return r;
        }).then(function (r) {
          S.lastDate = row.travel_date; if (row.travel_date < S.reg.from || row.travel_date > S.reg.to) S.reg = { from: weekStart(row.travel_date), to: addDays(weekStart(row.travel_date), 6) };
          toast(id ? 'Trip updated' : 'Trip saved');
          if (again) { location.hash = '#add'; route_(); } else location.hash = '#trips';
        }).catch(function (e) { btns.forEach(function (b) { b.disabled = false; }); $('t-err').textContent = friendly(e); });
      }
      $('tf').addEventListener('submit', function (e) { e.preventDefault(); save(false); });
      if ($('t-save2')) $('t-save2').onclick = function () { save(true); };
      if ($('t-del')) $('t-del').onclick = function () {
        confirmDelete('Delete this trip?', [tripLine(t)], function () {
          return q(sb.from('trips').delete().eq('id', id).select()).then(function (r) {
            if (!r || !r.length) throw new Error('permission denied');
            toast('Trip deleted'); location.hash = '#trips';
          });
        });
      };
    });
  }

  // ---------- Pilots ----------
  // Every completed trip, all time (read in pages of 1000, the most the database returns at once).
  function loadAllPilotSeats() {
    return qAll(function () { return sb.from('trips').select('pilot1_id,pilot2_id,status').eq('status', 'completed').order('id'); });
  }
  function vPilots(editId) {
    var ws = weekStart(today());
    return fresh(Promise.all([loadAllPilotSeats(), loadDocs()])).then(function (rr) {
      var tr = rr[0], D = rr[1], count = {}; tr.forEach(function (t) { if (t.status !== 'completed') return; [t.pilot1_id, t.pilot2_id].forEach(function (id) { if (id) count[id] = (count[id] || 0) + 1; }); });
      var ed = editId === 'new' ? (S.ro ? null : { active: true }) : (editId ? P(+editId) : null);
      var h = '<div class="row"><h2>Pilots</h2><span class="sp"></span><input id="pl-q" placeholder="Search name or phone" aria-label="Search pilots"><a class="btn" href="#pilots/new">+ Add pilot</a></div>';
      if (ed) {
        h += '<div class="card"><h3>' + (ed.id ? (S.ro ? '' : 'Edit ') + esc(ed.full_name) : 'Add pilot') + '</h3><form id="pf" class="form" novalidate>' +
          '<div><label for="p-name">Full name</label><input id="p-name" value="' + esc(ed.full_name || '') + '" required></div>' +
          '<div><label for="p-phone">Mobile</label><input id="p-phone" inputmode="tel" value="' + esc(ed.phone || '') + '" placeholder="10-digit mobile"></div>' +
          '<div><label for="p-wr">Per trip amount · paid weekly (₹)</label><input id="p-wr" inputmode="decimal" value="' + rateFor(ed, 'weekly') + '"></div>' +
          '<div><label for="p-mr">Per trip amount · paid monthly (₹)</label><input id="p-mr" inputmode="decimal" value="' + rateFor(ed, 'monthly') + '"></div>' +
          '<div><label for="p-cyc">Usually paid</label><select id="p-cyc"><option value="weekly"' + (ed.pay_cycle !== 'monthly' ? ' selected' : '') + '>Weekly</option><option value="monthly"' + (ed.pay_cycle === 'monthly' ? ' selected' : '') + '>Monthly</option></select></div>' +
          '<div class="hint" style="align-self:center">"Usually paid" decides which amount the Profit &amp; Loss counts for this pilot. Payments still lets you pick weekly or monthly each time.</div>' +
          '<div><label for="p-active">Status</label><select id="p-active"><option value="1"' + (ed.active ? ' selected' : '') + '>Active</option><option value="0"' + (!ed.active ? ' selected' : '') + '>Left / inactive</option></select></div>' +
          '<div class="full"><label for="p-notes">Notes (licence no., bank details reference, etc.)</label><input id="p-notes" value="' + esc(ed.notes || '') + '"></div>' +
          '<div class="full"><button class="btn">Save pilot</button> <a class="btn g" href="#pilots">' + (S.ro ? 'Close' : 'Cancel') + '</a><p class="err" id="p-err"></p></div></form></div>' +
          '<div class="card" id="p-docs">' + (ed.id ? '' : '<h3>Documents</h3><p class="sub">Save the pilot first, then add the photo, driving licence, Aadhaar card and other documents here.</p>') + '</div><div id="p-hist"></div>';
      }
      h += '<div class="card scroll"><table id="pl-t"><tr><th>Pilot</th><th>Mobile</th><th class="r">Per trip · weekly</th><th class="r">Per trip · monthly</th><th>Usually paid</th><th class="r" title="All trips done, as Pilot 1 or Pilot 2">Total trips</th>' + (D ? '<th>Documents</th>' : '') + '<th>Status</th><th></th></tr>' +
        S.pilots.map(function (p) {
          return '<tr data-s="' + esc((p.full_name + ' ' + (p.phone || '')).toLowerCase()) + '"><td>' + esc(p.full_name) + '</td><td>' + (p.phone ? '<a href="tel:+91' + esc(p.phone) + '">' + esc(p.phone) + '</a>' : '<span class="tag t-warn">Add mobile</span>') +
            '</td><td class="r">' + inr(rateFor(p, 'weekly')) + '</td><td class="r">' + inr(rateFor(p, 'monthly')) + '</td><td>' + (p.pay_cycle === 'monthly' ? 'Monthly' : 'Weekly') + '</td><td class="r">' + (count[p.id] || 0) + '</td>' + (D ? '<td>' + docSummary(D, p.id) + '</td>' : '') +
            '<td>' + (p.active ? '<span class="tag t-ok">Active</span>' : '<span class="tag t-grey">Inactive</span>') + '</td><td><a class="iconbtn" href="#pilots/' + p.id + '">' + (S.ro ? 'View' : 'Edit') + '</a></td></tr>';
        }).join('') + '</table>' + (S.pilots.length ? '' : '<p class="empty">No pilots yet.</p>') + '</div>';
      main.innerHTML = h;
      $('pl-q').oninput = function (e) { var s = e.target.value.toLowerCase(); document.querySelectorAll('#pl-t tr[data-s]').forEach(function (r) { r.hidden = s && r.dataset.s.indexOf(s) < 0; }); };
      if (ed && S.ro) $('pf').querySelectorAll('input, select').forEach(function (x) { x.disabled = true; });
      if (ed) {
        if (!S.ro) $('p-name').focus();
        if (ed.id) { history('pilots', ed.id, $('p-hist')); docsCard(ed, $('p-docs'), D); }
        $('pf').addEventListener('submit', function (e) {
          e.preventDefault();
          var row = { full_name: $('p-name').value.trim().replace(/\s+/g, ' '), phone: $('p-phone').value.replace(/\D/g, '').replace(/^(91)(\d{10})$/, '$2') || null,
            active: $('p-active').value === '1', notes: $('p-notes').value.trim() || null, pay_cycle: $('p-cyc').value };
          var num = function (id) { return Number(String($(id).value).replace(/[₹,\s]/g, '')); };
          row.weekly_rate = num('p-wr'); row.monthly_rate = num('p-mr');
          if (!(row.weekly_rate > 0) || !(row.monthly_rate > 0)) { $('p-err').textContent = 'Enter both per trip amounts.'; return; }
          if (row.full_name.length < 2) { $('p-err').textContent = 'Please enter the full name.'; return; }
          var op = ed.id ? sb.from('pilots').update(row).eq('id', ed.id).select() : sb.from('pilots').insert(row).select();
          q(op).then(function () { return loadRef(); }).then(function () { toast('Pilot saved'); location.hash = '#pilots'; })
            .catch(function (er) { $('p-err').textContent = /pilots_name_uq|duplicate/i.test(er.message) ? 'A pilot with this name already exists.' : friendly(er); });
        });
      }
    });
  }

  // ---------- Pilot documents ----------
  // Files are in the private "pilot-docs" bucket; links are signed and expire after 2 minutes.
  var BUCKET = 'pilot-docs';
  function loadDocs() {
    return Promise.all([q(sb.from('pilot_doc_types').select('*').order('sort').order('name')), q(sb.from('pilot_documents').select('*').order('uploaded_at', { ascending: false }))])
      .then(function (r) { return { types: r[0], docs: r[1] }; })
      .catch(function (e) { if (/pilot_doc|schema cache|does not exist/i.test(String(e && e.message))) return null; throw e; });
  }
  function latestDocs(D, pid) { var by = {}; D.docs.forEach(function (d) { if (d.pilot_id === pid) (by[d.doc_type_id] = by[d.doc_type_id] || []).push(d); }); return by; }
  function daysTo(d) { return Math.round((parse(d) - parse(today())) / 864e5); }
  function expiryTag(d) {
    if (!d) return ''; var n = daysTo(d);
    return n < 0 ? '<span class="tag t-bad">Expired ' + esc(fmt(d, false, true)) + '</span>' : n <= 30 ? '<span class="tag t-warn">Expires ' + esc(fmt(d, false, true)) + '</span>' : '<span class="sub">Valid till ' + esc(fmt(d, false, true)) + '</span>';
  }
  function docSummary(D, pid) {
    var by = latestDocs(D, pid), types = D.types.filter(function (t) { return t.active; }), have = types.filter(function (t) { return by[t.id]; }).length;
    var bad = types.some(function (t) { var d = by[t.id] && by[t.id][0]; return d && d.expires_on && daysTo(d.expires_on) <= 30; });
    return '<span class="tag ' + (bad ? 't-bad' : have === types.length ? 't-ok' : have ? 't-warn' : 't-grey') + '">' + have + ' of ' + types.length + (bad ? ' · check expiry' : '') + '</span>';
  }
  function isAadhaar(t) { return /aadh?aa?r/i.test(t.name); }
  function maskNo(t, n) { return n ? (isAadhaar(t) ? 'XXXX XXXX ' + esc(n) : esc(n)) : ''; }
  function signed(path) { return sb.storage.from(BUCKET).createSignedUrl(path, 120).then(function (r) { if (r.error) throw r.error; return r.data.signedUrl; }); }
  // Phone photos are often large: shrink images to at most 1600px before upload.
  function shrink(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 900000) return Promise.resolve(file);
    return new Promise(function (res) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); c.toBlob(function (b) { res(b && b.size < file.size ? new File([b], 'photo.jpg', { type: 'image/jpeg' }) : file); }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); res(file); };
      img.src = url;
    });
  }
  function docsCard(p, el, D) {
    if (!D) { el.innerHTML = '<h3>Documents</h3><div class="warn">⚠ Documents need one more setup step: run the latest pilots.sql in Supabase, then refresh this page.</div>'; return; }
    var by = latestDocs(D, p.id), open = S.docOpen || '';
    var types = D.types.filter(function (t) { return t.active || by[t.id]; });
    var h = '<div class="row" style="margin-bottom:6px"><h3 style="margin:0">Documents</h3><span class="sp"></span><span class="sub">🔒 Private. Only people who can sign in to this portal can open these.</span></div>' +
      '<div class="docs"><div class="dphoto" id="d-photo">' + (by[(types.filter(function (t) { return t.name === 'Photo'; })[0] || {}).id] ? '' : '<span>No photo</span>') + '</div><div class="scroll"><table><tr><th>Document</th><th>Details</th><th>Uploaded</th><th></th></tr>';
    types.forEach(function (t) {
      var list = by[t.id] || [], d = list[0];
      h += '<tr><td><b>' + esc(t.name) + '</b></td><td>' + (d ? [maskNo(t, d.doc_no), expiryTag(d.expires_on)].filter(Boolean).join('<br>') || '<span class="sub">—</span>' : '<span class="tag t-warn">Missing</span>') +
        '</td><td class="sub">' + (d ? esc(fmt(d.uploaded_at.slice(0, 10), false, true)) + '<br>' + esc(d.uploaded_by || '') + (list.length > 1 ? '<br><button class="linkbtn" data-older="' + t.id + '">' + (list.length - 1) + ' earlier upload' + (list.length > 2 ? 's' : '') + '</button>' : '') : '') +
        '</td><td class="r">' + (d ? '<button class="iconbtn" data-view="' + d.id + '">View</button> ' : '') + '<button class="iconbtn" data-up="' + t.id + '">' + (d ? 'Replace' : 'Upload') + '</button>' +
        (d && S.admin ? ' <button class="iconbtn" data-rm="' + d.id + '">Remove</button>' : '') + '</td></tr>';
      if (open === 'o' + t.id) h += list.slice(1).map(function (o) { return '<tr class="older"><td></td><td>' + [maskNo(t, o.doc_no), o.expires_on ? 'Valid till ' + esc(fmt(o.expires_on, false, true)) : ''].filter(Boolean).join(' · ') + '</td><td class="sub">' + esc(fmt(o.uploaded_at.slice(0, 10), false, true)) + ' · ' + esc(o.uploaded_by || '') + '</td><td class="r"><button class="iconbtn" data-view="' + o.id + '">View</button>' + (S.admin ? ' <button class="iconbtn" data-rm="' + o.id + '">Remove</button>' : '') + '</td></tr>'; }).join('');
      if (open === 'u' + t.id) h += '<tr><td colspan="4"><form id="du" class="form addbox" novalidate>' +
        '<div class="full"><label for="du-f">' + esc(t.name) + ' · photo or PDF (up to 10 MB)</label><input id="du-f" type="file" accept="image/*,application/pdf"' + (t.name === 'Photo' ? ' capture="user"' : '') + '></div>' +
        (t.has_number ? '<div><label for="du-n">' + (isAadhaar(t) ? 'Last 4 digits of Aadhaar' : esc(t.name) + ' number') + '</label><input id="du-n"' + (isAadhaar(t) ? ' inputmode="numeric" maxlength="14" placeholder="1234"' : ' maxlength="40"') + ' value="' + esc(d && d.doc_no || '') + '"></div>' : '') +
        (t.has_expiry ? '<div><label for="du-x">Valid till</label><input id="du-x" type="date" value="' + (d && d.expires_on || '') + '"></div>' : '') +
        '<div class="full"><button class="btn sm" id="du-go">Upload</button> <button type="button" class="linkbtn" id="du-x0">Cancel</button><p class="err" id="du-err"></p></div></form></td></tr>';
    });
    h += '</table></div></div>' + (isAadhaarNote(types) ? '<p class="sub">For Aadhaar, only the last 4 digits are typed in. The full number stays only on the uploaded card image.</p>' : '') +
      '<form id="dt" class="row" style="margin:12px 0 0" novalidate><input id="dt-n" placeholder="New document type, e.g. Bank passbook" maxlength="60" aria-label="New document type">' +
      '<label class="chk"><input type="checkbox" id="dt-num" checked> Has a number</label><label class="chk"><input type="checkbox" id="dt-exp"> Has an expiry date</label><button class="btn g sm">Add document type</button></form><p class="err" id="dt-err"></p>';
    el.innerHTML = h;
    var photoT = types.filter(function (t) { return t.name === 'Photo'; })[0], ph = photoT && by[photoT.id] && by[photoT.id][0];
    if (ph && /^image\//.test(ph.mime || 'image/')) signed(ph.path).then(function (u) { $('d-photo').innerHTML = '<img src="' + esc(u) + '" alt="Photo of ' + esc(p.full_name) + '">'; }).catch(function () {});
    function re(o) { S.docOpen = o; return loadDocs().then(function (nd) { D = nd; docsCard(p, el, D); }); }
    el.querySelectorAll('[data-view]').forEach(function (b) { b.onclick = function () {
      var d = D.docs.filter(function (x) { return x.id === +b.dataset.view; })[0], w = window.open('', '_blank');
      var dt = D.types.filter(function (x) { return x.id === d.doc_type_id; })[0];
      logAct('view', 'pilot_documents', 'Opened ' + (dt ? dt.name : 'document') + ' of ' + p.full_name, { pilot_id: p.id, doc_id: d.id });
      signed(d.path).then(function (u) { if (w) w.location = u; else location.href = u; }).catch(function (e) { if (w) w.close(); toast(friendly(e), true); });
    }; });
    el.querySelectorAll('[data-up]').forEach(function (b) { b.onclick = function () { re(open === 'u' + b.dataset.up ? '' : 'u' + b.dataset.up); }; });
    el.querySelectorAll('[data-older]').forEach(function (b) { b.onclick = function () { re(open === 'o' + b.dataset.older ? '' : 'o' + b.dataset.older); }; });
    el.querySelectorAll('[data-rm]').forEach(function (b) { b.onclick = function () {
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again to remove'; return; }
      var d = D.docs.filter(function (x) { return x.id === +b.dataset.rm; })[0];
      sb.storage.from(BUCKET).remove([d.path]).then(function (r) { if (r.error) throw r.error; return q(sb.from('pilot_documents').delete().eq('id', d.id).select()); })
        .then(function () { toast('Document removed'); re(open); }).catch(function (e) { toast(friendly(e), true); });
    }; });
    if ($('du')) {
      var t = types.filter(function (x) { return 'u' + x.id === open; })[0];
      $('du-x0').onclick = function () { re(''); };
      $('du').addEventListener('submit', function (e) {
        e.preventDefault(); $('du-err').textContent = '';
        var f = $('du-f').files[0], no = $('du-n') ? $('du-n').value.trim() : '', ex = $('du-x') ? $('du-x').value : '';
        if (!f) { $('du-err').textContent = 'Choose a photo or PDF first.'; return; }
        if (!/^image\/|application\/pdf/.test(f.type || '')) { $('du-err').textContent = 'Only photos (JPG, PNG) or PDF files.'; return; }
        if (isAadhaar(t) && no && !/^\d{4}$/.test(no)) { $('du-err').textContent = 'Type only the last 4 digits of the Aadhaar number.'; return; }
        $('du-go').disabled = true; $('du-go').textContent = 'Uploading…';
        shrink(f).then(function (file) {
          if (file.size > 10485760) throw new Error('That file is bigger than 10 MB. Take a smaller photo or scan.');
          var ext = file.type === 'application/pdf' ? 'pdf' : (file.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
          var path = p.id + '/' + t.id + '-' + Date.now() + '.' + ext;
          return sb.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false }).then(function (r) {
            if (r.error) throw r.error;
            return q(sb.from('pilot_documents').insert({ pilot_id: p.id, doc_type_id: t.id, doc_no: no || null, expires_on: ex || null, path: path, mime: file.type, size_bytes: file.size }).select());
          });
        }).then(function () { toast(t.name + ' uploaded'); re(''); })
          .catch(function (er) { $('du-go').disabled = false; $('du-go').textContent = 'Upload'; $('du-err').textContent = friendly(er); });
      });
    }
    $('dt').addEventListener('submit', function (e) {
      e.preventDefault(); var n = $('dt-n').value.trim().replace(/\s+/g, ' ');
      if (n.length < 2) { $('dt-err').textContent = 'Type the name of the document.'; return; }
      q(sb.from('pilot_doc_types').insert({ name: n, has_number: $('dt-num').checked, has_expiry: $('dt-exp').checked }).select())
        .then(function () { toast(n + ' added for all pilots'); re(''); })
        .catch(function (er) { $('dt-err').textContent = /duplicate|unique/i.test(er.message || '') ? 'That document type already exists.' : friendly(er); });
    });
  }
  function isAadhaarNote(types) { return types.some(isAadhaar); }

  // ---------- Charging Stations ----------
  function setupNote(what) { return '<div class="card"><div class="warn">⚠ ' + what + ' need one more setup step: run the latest pilots.sql in Supabase, then refresh this page.</div></div>'; }
  function vStations(edit) {
    if (S.noEnergy) { main.innerHTML = '<div class="row"><h2>Charging Stations</h2></div>' + setupNote('Charging Stations'); return; }
    var eid = edit && S.admin && !/^p/.test(edit) ? +edit : 0;
    var openP = S.stOpen || (S.stOpen = {}), td = today();
    var hist = function (sid) { return (S.prices || []).filter(function (p) { return p.station_id === sid; }).sort(function (a, b) { return a.from_date < b.from_date ? -1 : 1; }); };
    var priceCell = function (x) {
      if (S.noPrice) return '<span class="sub">—</span>';
      var now = priceOn(x.id, td), next = hist(x.id).filter(function (p) { return p.from_date > td; })[0];
      return (now ? '<b>' + rate2(now.price) + '</b><span class="sub"> per kWh</span><div class="sub">w.e.f. ' + esc(fmt(now.from_date, false, true)) + '</div>' : '<span class="sub">Not set</span>') +
        (next ? '<div class="sub"><span class="tag t-info">' + rate2(next.price) + ' from ' + esc(fmt(next.from_date, false, true)) + '</span></div>' : '');
    };
    var priceRow = function (x) {
      var l = hist(x.id);
      var t = '<div class="prh"><h4>Unit price history · ' + esc(x.name) + '</h4>' + (l.length ? '<table class="prt"><tr><th>With effect from</th><th>Till</th><th class="r">Unit price<div class="thn">₹ per kWh, excl. GST</div></th><th>Note</th><th>Added by</th>' + (S.admin ? '<th></th>' : '') + '</tr>' +
        l.map(function (p, i) {
          var nx = l[i + 1], till = nx ? fmt(addDays(nx.from_date, -1), false, true) : 'Ongoing', cur = p.from_date <= td && (!nx || nx.from_date > td);
          if (S.admin && S.prEdit === p.id) return '<tr><td colspan="6"><form class="row prf" data-pre="' + p.id + '" style="margin:0" novalidate><label class="fl">With effect from<input type="date" name="d" value="' + p.from_date + '"></label><label class="fl">₹ per kWh (excl. GST)<input type="number" name="p" inputmode="decimal" min="0.01" max="999" step="0.01" value="' + Number(p.price) + '"></label><label class="fl">Note<input name="n" maxlength="200" value="' + esc(p.note || '') + '" placeholder="Optional"></label><button class="btn sm">Save</button><button type="button" class="linkbtn" data-prx="1">Cancel</button></form><p class="err" id="pre-err"></p></td></tr>';
          return '<tr' + (cur ? ' class="cur"' : '') + '><td class="nw"><b>' + esc(fmt(p.from_date, true, true)) + '</b>' + (cur ? ' <span class="tag t-ok">Now</span>' : p.from_date > td ? ' <span class="tag t-info">Upcoming</span>' : '') + '</td><td class="nw" data-l="Till">' + esc(till) + '</td><td class="r" data-l="Unit price"><b>' + rate2(p.price) + '</b><span class="sub"> per kWh</span></td><td data-l="Note">' + esc(p.note || '—') + '</td><td class="sub" data-l="Added by">' + esc((p.created_by || '').split('@')[0] || '—') + '</td>' +
            (S.admin ? '<td class="r nw"><button type="button" class="iconbtn" data-pred="' + p.id + '">Correct</button> <button type="button" class="iconbtn del" data-prdel="' + p.id + '">Remove</button></td>' : '') + '</tr>';
        }).join('') + '</table>' : '<p class="empty" style="padding:8px 0">No unit price yet. ' + (S.admin ? 'Add the first one below.' : 'Only an admin can add one.') + '</p>') +
        (S.admin ? '<form class="row prf prn" data-prn="' + x.id + '" style="margin:12px 0 0" novalidate><b class="prl">New unit price</b><label class="fl">₹ per kWh (excl. GST)<input type="number" name="p" inputmode="decimal" min="0.01" max="999" step="0.01" placeholder="e.g. 18.50"></label><label class="fl">With effect from<input type="date" name="d" value="' + td + '"></label><label class="fl">Note<input name="n" maxlength="200" placeholder="Optional, e.g. new tariff order"></label><button class="btn g sm">Add price</button></form><p class="err" id="prn-err-' + x.id + '"></p>' : '') +
        '<p class="sub" style="margin:8px 0 0">Unit prices are excluding GST. Each charging entry is costed at the price in effect on the trip\'s travel date. A new price applies only from its date, so costs already reported for earlier dates stay the same.</p></div>';
      return '<tr class="prrow"><td colspan="5">' + t + '</td></tr>';
    };
    var h = '<div class="row"><h2>Charging Stations</h2></div><p class="muted small" style="margin-top:-6px">Where coaches charge. Used when recording units charged on a trip. ' + (S.admin ? 'Only admins can edit, retire or delete a station, or change its unit price.' : S.ro ? 'View only.' : 'To change a station or its unit price, ask an admin.') + '</p>' +
      (S.noPrice ? '<div class="card"><div class="warn">⚠ Unit prices need one more setup step: the admin runs the latest pilots.sql in Supabase, then refreshes this page.</div></div>' : '') +
      '<div class="card"><div class="scroll"><table class="sttab"><tr><th>Station</th><th>Place</th><th>Unit price now<div class="thn">₹ per kWh, excl. GST</div></th><th>Status</th><th></th></tr>' +
      S.stations.map(function (x) {
        if (x.id === eid) return '<tr><td colspan="5"><form id="se2" class="row" style="margin:0" novalidate><input id="se2-n" value="' + esc(x.name) + '" aria-label="Station name"><input id="se2-p" value="' + esc(x.place || '') + '" placeholder="Place" aria-label="Place"><button class="btn sm">Save</button><a class="linkbtn" href="#stations">Cancel</a></form><p class="err" id="se2-err"></p></td></tr>';
        var n = hist(x.id).length, op = !!openP[x.id] && !S.noPrice;
        return '<tr' + (op ? ' class="propen"' : '') + '><td><b>' + esc(x.name) + '</b></td><td>' + esc(x.place || '—') + '</td><td>' + priceCell(x) + '</td><td>' + (x.active ? '<span class="tag t-ok">In use</span>' : '<span class="tag t-grey">Retired</span>') + '</td><td class="r nw">' +
          (S.noPrice ? '' : '<button type="button" class="iconbtn' + (op ? ' on' : '') + '" data-prt="' + x.id + '">' + (op ? 'Hide prices' : 'Unit prices' + (n ? ' (' + n + ')' : '')) + '</button> ') +
          (S.admin ? '<a class="iconbtn" href="#stations/' + x.id + '">Edit</a> <button class="iconbtn" data-stx="' + x.id + '" data-on="' + (x.active ? 0 : 1) + '">' + (x.active ? 'Retire' : 'Restore') + '</button> <button class="iconbtn del" data-delst="' + x.id + '">Delete</button>' : '') + '</td></tr>' + (op ? priceRow(x) : '');
      }).join('') + '</table></div>' + (S.stations.length ? '' : '<p class="empty">No stations yet.</p>') +
      (S.ro ? '' : '<form id="sf2" class="row" style="margin:12px 0 0" novalidate><input id="sf2-n" placeholder="Station name, e.g. Kodad" aria-label="New station name"><input id="sf2-p" placeholder="Place, e.g. Suryapet, NH 65" aria-label="Place"><button class="btn g">Add station</button></form><p class="err" id="sf2-err"></p>') + '</div>';
    main.innerHTML = h;
    var dup = function (id) { return function (e) { $(id).textContent = /duplicate|unique|_uq/i.test(e.message || '') ? 'A station with this name already exists.' : friendly(e); }; };
    if ($('sf2')) $('sf2').addEventListener('submit', function (e) {
      e.preventDefault(); var n = $('sf2-n').value.trim().replace(/\s+/g, ' ');
      if (n.length < 2) { $('sf2-err').textContent = 'Enter the station name.'; return; }
      q(sb.from('charging_stations').insert({ name: n, place: $('sf2-p').value.trim() || null }).select()).then(loadRef).then(function () { toast('Station added'); route_(); }).catch(dup('sf2-err'));
    });
    if ($('se2')) { $('se2-n').focus(); $('se2').addEventListener('submit', function (e) {
      e.preventDefault(); var n = $('se2-n').value.trim().replace(/\s+/g, ' ');
      if (n.length < 2) { $('se2-err').textContent = 'Enter the station name.'; return; }
      q(sb.from('charging_stations').update({ name: n, place: $('se2-p').value.trim() || null }).eq('id', eid).select()).then(function (r) { if (!r || !r.length) throw new Error('permission denied'); return loadRef(); }).then(function () { toast('Station saved'); location.hash = '#stations'; }).catch(dup('se2-err'));
    }); }
    // ----- unit prices -----
    main.querySelectorAll('[data-prt]').forEach(function (b) { b.onclick = function () { var id = +b.dataset.prt; openP[id] = !openP[id]; S.prEdit = 0; vStations(edit); }; });
    // Charging already recorded at a station, with each entry's travel date (to show which entries a price covers).
    var atSt = {};
    var chargesAt = function (sid) {
      if (atSt[sid]) return atSt[sid];
      return (atSt[sid] = qAll(function () { return sb.from('trip_charges').select('id,trip_id,units').eq('station_id', sid).order('id'); }).then(function (cs) {
        var ids = cs.map(function (c) { return c.trip_id; }).filter(function (v, i, a) { return a.indexOf(v) === i; }), parts = [];
        for (var i = 0; i < ids.length; i += 150) parts.push(q(sb.from('trips').select('id,travel_date').in('id', ids.slice(i, i + 150))));
        return Promise.all(parts).then(function (rs) { var d = {}; rs.forEach(function (l) { l.forEach(function (t) { d[t.id] = t.travel_date; }); }); return cs.map(function (c) { return { id: c.id, u: Number(c.units), d: d[c.trip_id] }; }).filter(function (c) { return c.d; }); });
      }));
    };
    // Entries whose cost would change if a price starting on 'from' were added/changed/removed (until the next price after it).
    var window_ = function (sid, from, skipId) { var nx = hist(sid).filter(function (p) { return p.id !== skipId && p.from_date > from; })[0]; return { a: from, b: nx ? nx.from_date : null }; };
    var countIn = function (list, w) { return list.filter(function (c) { return c.d >= w.a && (!w.b || c.d < w.b); }); };
    var confirmBtn = function (btn, txt) { btn.dataset.sure = '1'; btn._t = btn._t || btn.textContent; btn.textContent = txt; btn.classList.add('sure'); setTimeout(function () { if (btn.isConnected && btn.dataset.sure === '1') { btn.dataset.sure = ''; btn.textContent = btn._t; btn.classList.remove('sure'); } }, 8000); };
    var readForm = function (f) { var p = Number(String(f.p.value).replace(/[,\s₹]/g, '')), d = f.d.value; return { p: p, d: d, n: f.n.value.trim() || null, err: !(p > 0 && p < 1000) ? 'Enter the unit price in ₹ per kWh (for example 18.50).' : !/^\d{4}-\d{2}-\d{2}$/.test(d) ? 'Choose the "with effect from" date.' : '' }; };
    var prErr = function (e) { return /duplicate|unique|_uq/i.test(e.message || '') ? 'This station already has a price from that date. Use Correct on that line instead.' : /station_prices/i.test(e.message || '') && /exist|schema|relation/i.test(e.message || '') ? 'Run the latest pilots.sql in Supabase first.' : friendly(e); };
    main.querySelectorAll('[data-prn]').forEach(function (f) { f.addEventListener('submit', function (e) {
      e.preventDefault(); var sid = +f.dataset.prn, r = readForm(f), el = $('prn-err-' + sid), btn = f.querySelector('button');
      el.textContent = r.err; if (r.err) return;
      if (hist(sid).some(function (p) { return p.from_date === r.d; })) { el.textContent = 'This station already has a price from ' + fmt(r.d, false, true) + '. Use Correct on that line instead.'; return; }
      var go = function () {
        btn.disabled = true;
        q(sb.from('station_prices').insert({ station_id: sid, price: r.p, from_date: r.d, note: r.n }).select()).then(loadRef)
          .then(function () { toast('Unit price ' + rate2(r.p) + ' added from ' + fmt(r.d, false, true)); route_(); }).catch(function (er) { btn.disabled = false; el.textContent = prErr(er); });
      };
      if (btn.dataset.sure === '1') { go(); return; }
      btn.disabled = true;
      chargesAt(sid).then(function (all) {
        btn.disabled = false;
        var w = window_(sid, r.d), hit = countIn(all, w), cur = priceOn(sid, r.d);
        if (!hit.length) { go(); return; }
        el.innerHTML = '<span class="info">' + hit.length + ' charging entr' + (hit.length > 1 ? 'ies' : 'y') + ' already recorded from ' + esc(fmt(r.d, false, true)) + (w.b ? ' to ' + esc(fmt(addDays(w.b, -1), false, true)) : '') + ' will be costed at ' + rate2(r.p) + (cur ? ' instead of ' + rate2(cur.price) : '') + '. Costs before ' + esc(fmt(r.d, false, true)) + ' stay the same.</span>';
        confirmBtn(btn, 'Yes, add price');
      }).catch(function (er) { btn.disabled = false; el.textContent = friendly(er); });
    }); });
    // Changing a typed value cancels a pending "Yes, ..." confirmation so the check runs again.
    main.querySelectorAll('.prf').forEach(function (f) { f.addEventListener('input', function () { var b = f.querySelector('button.sure'); if (b) { b.dataset.sure = ''; b.textContent = b._t; b.classList.remove('sure'); } var e = f.nextElementSibling; if (e && e.classList.contains('err')) e.textContent = ''; }); });
    main.querySelectorAll('[data-pred]').forEach(function (b) { b.onclick = function () { S.prEdit = +b.dataset.pred; vStations(edit); }; });
    main.querySelectorAll('[data-prx]').forEach(function (b) { b.onclick = function () { S.prEdit = 0; vStations(edit); }; });
    main.querySelectorAll('[data-pre]').forEach(function (f) { f.addEventListener('submit', function (e) {
      e.preventDefault(); var id = +f.dataset.pre, old = (S.prices || []).filter(function (p) { return p.id === id; })[0], r = readForm(f), el = $('pre-err'), btn = f.querySelector('button');
      el.textContent = r.err; if (r.err || !old) return;
      if (hist(old.station_id).some(function (p) { return p.id !== id && p.from_date === r.d; })) { el.textContent = 'This station already has another price from ' + fmt(r.d, false, true) + '.'; return; }
      var go = function () {
        btn.disabled = true;
        q(sb.from('station_prices').update({ price: r.p, from_date: r.d, note: r.n }).eq('id', id).select()).then(function (x) { if (!x || !x.length) throw new Error('permission denied'); S.prEdit = 0; return loadRef(); })
          .then(function () { toast('Unit price corrected'); route_(); }).catch(function (er) { btn.disabled = false; el.textContent = prErr(er); });
      };
      if (btn.dataset.sure === '1') { go(); return; }
      btn.disabled = true;
      chargesAt(old.station_id).then(function (all) {
        btn.disabled = false;
        var a = countIn(all, window_(old.station_id, old.from_date, id)), b = countIn(all, window_(old.station_id, r.d, id)), seen = {}, n = 0;
        a.concat(b).forEach(function (c) { var k = c.id; if (!seen[k]) { seen[k] = 1; n++; } });
        if (!n || (Number(old.price) === r.p && old.from_date === r.d)) { go(); return; }
        el.innerHTML = '<span class="info">This correction changes the cost of ' + n + ' charging entr' + (n > 1 ? 'ies' : 'y') + ' already recorded, including in reports already downloaded. To change the price from a new date only, Cancel and use "New unit price" instead.</span>';
        confirmBtn(btn, 'Yes, correct it');
      }).catch(function (er) { btn.disabled = false; el.textContent = friendly(er); });
    }); });
    main.querySelectorAll('[data-prdel]').forEach(function (b) { b.onclick = function () {
      var id = +b.dataset.prdel, p = (S.prices || []).filter(function (x) { return x.id === id; })[0];
      if (!p) return;
      if (b.dataset.sure === '1') {
        b.disabled = true;
        q(sb.from('station_prices').delete().eq('id', id).select()).then(function (x) { if (!x || !x.length) throw new Error('permission denied'); return loadRef(); })
          .then(function () { toast('Unit price removed'); route_(); }).catch(function (er) { b.disabled = false; toast(prErr(er), true); });
        return;
      }
      b.disabled = true;
      chargesAt(p.station_id).then(function (all) {
        b.disabled = false;
        var n = countIn(all, window_(p.station_id, p.from_date, id)).length;
        if (n) toast(n + ' charging entr' + (n > 1 ? 'ies use' : 'y uses') + ' this price. Removing it changes their cost. Tap again to remove.', true);
        confirmBtn(b, 'Sure? Tap to remove');
      }).catch(function (er) { b.disabled = false; toast(friendly(er), true); });
    }; });
    main.querySelectorAll('[data-stx]').forEach(function (b) { b.onclick = function () { after(sb.from('charging_stations').update({ active: b.dataset.on === '1' }).eq('id', +b.dataset.stx).select(), 'Station updated'); }; });
    main.querySelectorAll('[data-delst]').forEach(function (b) { b.onclick = function () {
      var x = ST(+b.dataset.delst), msg = x.name + ' has charging recorded on trips, so it can\'t be deleted. Use Retire instead.';
      if (b.dataset.sure !== '1') {
        b.disabled = true;
        q(sb.from('trip_charges').select('id').eq('station_id', x.id).limit(1)).then(function (r) {
          b.disabled = false; if (r.length) { toast(msg, true); return; }
          b.dataset.sure = '1'; b.textContent = 'Sure? Tap to delete'; b.classList.add('sure');
          setTimeout(function () { if (b.isConnected && b.dataset.sure === '1') { b.dataset.sure = ''; b.textContent = 'Delete'; b.classList.remove('sure'); } }, 5000);
        }).catch(function (e) { b.disabled = false; toast(friendly(e), true); });
        return;
      }
      b.disabled = true;
      q(sb.from('charging_stations').delete().eq('id', x.id).select()).then(function (r) { if (!r || !r.length) throw new Error('permission denied'); return loadRef(); })
        .then(function () { toast(x.name + ' deleted'); route_(); }).catch(function (e) { b.disabled = false; toast(/foreign key|violates/i.test(e.message || '') ? msg : friendly(e), true); });
    }; });
  }

  // ---------- Energy (units charged) ----------
  function vEnergy() {
    if (S.noEnergy) { main.innerHTML = '<div class="row"><h2>Energy</h2></div>' + setupNote('Energy records'); return; }
    var from = S.en.from, to = S.en.to, nd = Math.round((parse(to) - parse(from)) / 864e5) + 1;
    return fresh(loadTrips(from, to)).then(function (trips) {
      trips = trips.filter(function (t) { return t.status === 'completed'; });
      return fresh(loadCharges(trips)).then(function (CH) {
        var stSel = S.enSts || [], stOk = function (id) { return !stSel.length || stSel.indexOf(String(id)) >= 0; };
        var stO = stSel.length === 1 ? ST(+stSel[0]) : null, stMany = stSel.length > 1;
        var PR = !S.noPrice, lines = []; trips.forEach(function (t) { (CH[t.id] || []).forEach(function (c) { if (stOk(c.station_id)) { var pr = priceOn(c.station_id, t.travel_date); lines.push({ c: c, t: t, p: pr ? Number(pr.price) : null, cost: chCost(c, t) }); } }); });
        if (stSel.length) trips = trips.filter(function (t) { return (CH[t.id] || []).some(function (c) { return stOk(c.station_id); }); });
        var total = lines.reduce(function (n, x) { return n + Number(x.c.units); }, 0);
        var byS = {}, byC = {}, byD = {}, byDc = {}, cost = 0, pu = 0, unp = 0;
        // Cost = units x unit price in effect on the trip's travel date. Entries with no price for that date are counted separately.
        var addC = function (o, x) { if (x.cost != null) { o.c += x.cost; o.pu += Number(x.c.units); } else o.np++; };
        lines.forEach(function (x) {
          var s = byS[x.c.station_id] || (byS[x.c.station_id] = { n: 0, u: 0, c: 0, pu: 0, np: 0 }); s.n++; s.u += Number(x.c.units); addC(s, x);
          var cc = byC[x.t.coach_id] || (byC[x.t.coach_id] = { trips: {}, u: 0, c: 0, pu: 0, np: 0 }); cc.trips[x.t.id] = 1; cc.u += Number(x.c.units); addC(cc, x);
          var d = byD[x.t.travel_date] || (byD[x.t.travel_date] = {}); d[x.c.station_id] = (d[x.c.station_id] || 0) + Number(x.c.units);
          var dc = byDc[x.t.travel_date] || (byDc[x.t.travel_date] = { c: 0, pu: 0, np: 0 }); addC(dc, x);
          if (x.cost != null) { cost += x.cost; pu += Number(x.c.units); } else unp++;
        });
        var cS = function (o) { return o.pu ? rup(o.c) + (o.np ? '<div class="sub">+ ' + o.np + ' not priced</div>' : '') : '—'; }, aS = function (o) { return o.pu ? rate2(o.c / o.pu) : '—'; };
        var sIds = Object.keys(byS).map(Number).sort(function (a, b) { return byS[b].u - byS[a].u; });
        var withCh = trips.filter(function (t) { return CH[t.id]; }).length;
        var sname = function (id) { var x = ST(id); return x ? x.name : 'Unknown'; };
        // Station view: every charging entry at the chosen station.
        var entTable = '<table><tr><th>Date</th><th>Dep</th><th>Route</th><th>Service no.</th><th>Coach</th><th>Pilot 1</th><th>Pilot 2</th><th class="r">Units (kWh)</th>' + (PR ? '<th class="r">Unit price<div class="thn">₹ per kWh, excl. GST</div></th><th class="r">Cost</th>' : '') + '</tr>' + lines.slice().sort(function (a, b) { return a.t.travel_date < b.t.travel_date ? -1 : a.t.travel_date > b.t.travel_date ? 1 : depOf(a.t) < depOf(b.t) ? -1 : 1; }).map(function (x) {
          return '<tr><td>' + esc(fmt(x.t.travel_date, true)) + '</td><td>' + esc(hhmm(depOf(x.t))) + '</td><td>' + esc(tripRoute(x.t)) + '</td><td class="sub">' + esc(tripCode(x.t)) + '</td><td>' + esc((C(x.t.coach_id) || {}).reg_no || '') + '</td><td>' + esc(pname(x.t.pilot1_id)) + '</td><td>' + (x.t.pilot2_id ? esc(pname(x.t.pilot2_id)) : '—') + '</td><td class="r">' + units(x.c.units) + '</td>' + (PR ? '<td class="r">' + (x.p == null ? '<span class="tag t-warn">Not set</span>' : rate2(x.p)) + '</td><td class="r">' + (x.cost == null ? '—' : rup(x.cost)) + '</td>' : '') + '</tr>';
        }).join('') + '<tr class="total"><td>Total</td><td></td><td></td><td></td><td></td><td></td><td></td><td class="r">' + units(total) + '</td>' + (PR ? '<td class="r">' + (pu ? rate2(cost / pu) : '—') + '</td><td class="r">' + (pu ? rup(cost) : '—') + '</td>' : '') + '</tr></table>';
        var stTable = '<table><tr><th>Station</th><th class="r">Stops</th><th class="r">Units (kWh)</th><th class="r">Share</th>' + (PR ? '<th class="r">Cost</th><th class="r">Avg price<div class="thn">₹ per kWh, excl. GST</div></th>' : '') + '</tr>' + sIds.map(function (id) {
          return '<tr><td><a href="#energy" data-enst="' + id + '">' + esc(sname(id)) + '</a><div class="sub">' + esc((ST(id) || {}).place || '') + '</div></td><td class="r">' + byS[id].n + '</td><td class="r">' + units(byS[id].u) + '</td><td class="r">' + Math.round(byS[id].u * 100 / total) + '%</td>' + (PR ? '<td class="r">' + cS(byS[id]) + '</td><td class="r">' + aS(byS[id]) + '</td>' : '') + '</tr>';
        }).join('') + '<tr class="total"><td>Total</td><td class="r">' + lines.length + '</td><td class="r">' + units(total) + '</td><td class="r">100%</td>' + (PR ? '<td class="r">' + (pu ? rup(cost) : '—') + '</td><td class="r">' + (pu ? rate2(cost / pu) : '—') + '</td>' : '') + '</tr></table>';
        var cIds = Object.keys(byC).map(Number);
        var coTable = '<table><tr><th>Coach</th><th class="r">Trips with charging</th><th class="r">Units (kWh)</th>' + (PR ? '<th class="r">Cost</th>' : '') + '</tr>' + cIds.map(function (id) {
          return '<tr><td>' + esc((C(id) || {}).reg_no || '?') + '</td><td class="r">' + Object.keys(byC[id].trips).length + '</td><td class="r">' + units(byC[id].u) + '</td>' + (PR ? '<td class="r">' + cS(byC[id]) + '</td>' : '') + '</tr>';
        }).join('') + '<tr class="total"><td>Total</td><td class="r">' + withCh + '</td><td class="r">' + units(total) + '</td>' + (PR ? '<td class="r">' + (pu ? rup(cost) : '—') + '</td>' : '') + '</tr></table>';
        var days = Object.keys(byD).sort();
        var dayTable = '<table><tr><th>Date</th>' + sIds.map(function (id) { return '<th class="r">' + esc(sname(id)) + '</th>'; }).join('') + '<th class="r">Total kWh</th>' + (PR ? '<th class="r">Cost</th>' : '') + '</tr>' + days.map(function (d) {
          var tt = 0; return '<tr><td>' + esc(fmt(d, true)) + '</td>' + sIds.map(function (id) { var v = byD[d][id] || 0; tt += v; return '<td class="r">' + (v ? units(v) : '—') + '</td>'; }).join('') + '<td class="r"><b>' + units(tt) + '</b></td>' + (PR ? '<td class="r">' + cS(byDc[d]) + '</td>' : '') + '</tr>';
        }).join('') + '</table>';
        var h = '<div class="row"><h2>Energy</h2><span class="sp"></span>' + rangeBar('en', from, to) + '</div>' +
          '<div class="row">' + msel('enst', S.stations, stSel, function (x) { return x.name; }, 'All stations', 'stations') + '<span class="sp"></span>' +
          '<button class="btn g" id="en-dl"' + (lines.length ? '' : ' disabled title="No charging in these dates"') + '>Download Excel</button><button class="btn" id="en-pdf"' + (lines.length ? '' : ' disabled title="No charging in these dates"') + '>Download PDF</button>' + '</div>' +
          '<p class="muted small" style="margin-top:-6px">' + (stO ? '<b>' + esc(stO.name) + '</b>' + (stO.place ? ' · ' + esc(stO.place) : '') + ' · ' : stMany ? '<b>' + stSel.length + ' stations</b> · ' : '') + '<b>' + esc(rangeLabel(from, to)) + '</b> (' + nd + ' day' + (nd > 1 ? 's' : '') + '). Units (kWh) charged, as recorded on each trip.' + (stSel.length ? ' <a href="#energy" id="en-all">Show all stations</a>' : ' Click a station to see its details.') + '</p>' +
          '<div class="grid k4">' + kpi(units(total), 'Units charged (kWh)') + kpi(lines.length, 'Charging stops') + (stO ? kpi(units(lines.length ? total / lines.length : 0), 'Average units per stop') + kpi(Object.keys(byC).length, 'Coaches charged') : kpi(sIds.length, 'Stations used') + kpi(withCh + ' of ' + trips.length, 'Trips with charging')) + '</div>' +
          (PR && lines.length ? '<div class="grid k4">' + kpi(pu ? rup(cost) : '—', 'Cost of charging (excl. GST)') + kpi(pu ? rate2(cost / pu) : '—', 'Average price per kWh') + kpi(unp ? '<span style="color:var(--amber)">' + unp + '</span>' : '0', 'Entries without a unit price') + kpi(pu && withCh ? rup(cost / withCh) : '—', 'Average cost per trip charged') + '</div>' +
            (unp ? '<div class="warn" style="margin-bottom:14px">⚠ ' + unp + ' charging entr' + (unp > 1 ? 'ies have' : 'y has') + ' no unit price in effect on ' + (unp > 1 ? 'their' : 'its') + ' date, so ' + (unp > 1 ? 'they are' : 'it is') + ' not in the cost. ' + (S.admin ? 'Add the price in <a href="#stations">Charging Stations</a>.' : 'An admin can add the price in Charging Stations.') + '</div>' : '') : '');
        if (!lines.length) h += '<div class="card"><p class="empty">' + (stSel.length ? 'No charging at ' + (stO ? esc(stO.name) : 'these stations') + ' in these dates. <a href="#energy" id="en-all2">Show all stations</a>' : 'No charging recorded in these dates. Add it with the ⚡ button in the Trip Register.') + '</p></div>';
        else if (stO) h += '<div class="card scroll"><h3>Charging at ' + esc(stO.name) + '</h3>' + entTable + '</div>' +
          '<div class="grid two"><div class="card scroll"><h3>Units by coach</h3>' + coTable + '</div><div class="card scroll"><h3>Day by day</h3>' + dayTable + '</div></div>';
        else h += '<div class="grid two"><div class="card scroll"><h3>Units by station</h3>' + stTable + '</div><div class="card scroll"><h3>Units by coach</h3>' + coTable + '</div></div>' +
          '<div class="card scroll"><h3>Day by day</h3>' + dayTable + '</div>';
        main.innerHTML = h;
        bindRange('en', function (f, t) { S.en = { from: f, to: t }; });
        bindMsel('enst', function (v) { S.enSts = v; route_(); });
        ['en-all', 'en-all2'].forEach(function (id) { if ($(id)) $(id).onclick = function (e) { e.preventDefault(); S.enSts = []; route_(); }; });
        main.querySelectorAll('[data-enst]').forEach(function (a) { a.onclick = function (e) { e.preventDefault(); S.enSts = [a.dataset.enst]; route_(); }; });
        if ($('en-dl')) $('en-dl').onclick = function () {
          var flt = dlFilters('en').filters;
          var out = [['Energy · ' + rangeLabel(from, to) + (flt.length ? ' · ' + flt.join(' · ') : '')], [], ['Travel date', 'Departure', 'Service no.', 'Route', 'Coach', 'Pilot 1', 'Pilot 2', 'Station', 'Place', 'Units (kWh)'].concat(PR ? ['Unit price (Rs per kWh, excl. GST, in effect on travel date)', 'Cost (Rs, excl. GST)'] : [])];
          lines.forEach(function (x) { out.push([x.t.travel_date, hhmm(depOf(x.t)), tripCode(x.t), tripRoute(x.t), (C(x.t.coach_id) || {}).reg_no, pname(x.t.pilot1_id), x.t.pilot2_id ? pname(x.t.pilot2_id) : '', sname(x.c.station_id), (ST(x.c.station_id) || {}).place || '', Number(x.c.units)].concat(PR ? [x.p == null ? 'Not set' : x.p, x.cost == null ? '' : x.cost] : [])); });
          if (PR) out.push(['Total', '', '', '', '', '', '', '', '', Math.round(total * 100) / 100, pu ? Math.round(cost / pu * 100) / 100 : '', Math.round(cost * 100) / 100]);
          csv('EVGO-energy-' + (stO ? stO.name.replace(/\W+/g, '-') + '-' : stMany ? stSel.length + '-stations-' : '') + from + '-to-' + to + '.csv', out);
        };
        if ($('en-pdf')) $('en-pdf').onclick = function () {
          openPdf(function (w, logo) {
            var body = pdfTop(logo, stO ? 'Station Energy Statement' : 'Energy Statement', (stO ? stO.name + (stO.place ? ', ' + stO.place : '') + ' · ' : stMany ? stSel.map(function (id) { return sname(+id); }).join(', ') + ' · ' : 'Units charged · ') + rangeLabel(from, to) + ' (' + nd + ' day' + (nd > 1 ? 's' : '') + ')', [['Generated on', genStamp()], ['Prepared by', S.email]]) +
              '<div class="kp"><div><span>Units charged</span><b>' + units(total) + '</b><i>kWh</i></div><div><span>Charging stops</span><b>' + lines.length + '</b><i>recorded on trips</i></div><div><span>Stations used</span><b>' + sIds.length + '</b><i>locations</i></div><div><span>Trips with charging</span><b>' + withCh + '</b><i>of ' + trips.length + ' trips</i></div></div>' +
              (PR ? '<div class="kp kp2"><div><span>Cost of charging</span><b>' + (pu ? rup(cost) : '—') + '</b><i>' + (unp ? unp + ' entries without price' : 'all entries priced') + '</i></div><div><span>Average price</span><b>' + (pu ? rate2(cost / pu) : '—') + '</b><i>per kWh</i></div><div><span>Average cost</span><b>' + (pu && withCh ? rup(cost / withCh) : '—') + '</b><i>per trip charged</i></div><div><span>Units priced</span><b>' + units(pu) + '</b><i>kWh</i></div></div>' : '') +
              (stO ? '<h2>Charging entries</h2>' + entTable.replace('<table>', '<table class="t">') : '<h2>Units by station</h2>' + stTable.replace('<table>', '<table class="t">').replace(/<a [^>]*>|<\/a>/g, '')) + '<h2>Units by coach</h2>' + coTable.replace('<table>', '<table class="t">') +
              (days.length <= 62 ? '<h2>Day by day</h2>' + dayTable.replace('<table>', '<table class="t">') : '') +
              '<p class="note">Units (kWh) as reported by pilots and recorded by the Command Center.' + (PR ? ' Cost = units × the station\'s unit price in effect on the trip\'s travel date (Charging Stations, with effect from dates). All costs exclude GST.' + (unp ? ' ' + unp + ' entr' + (unp > 1 ? 'ies have' : 'y has') + ' no unit price for ' + (unp > 1 ? 'their' : 'its') + ' date and ' + (unp > 1 ? 'are' : 'is') + ' not in the cost.' : '') : '') + '</p>' +
              pdfSign([['Prepared by', 'Command Center'], ['Checked by', 'Operations'], ['Approved by', 'Authorised signatory']]) +
              '<footer><span>EVGO Private Limited · Energy Statement · ' + esc(rangeLabel(from, to)) + '</span><span>Computer-generated statement</span></footer>';
            pdfOut(w, 'EVGO Energy ' + (stO ? stO.name + ' ' : '') + from + ' to ' + to, body.replace(/<tr class="total">/g, '<tr class="tot">').replace(/<div class="sub">/g, '<div class="m">').replace(/<span class="tag[^"]*">([^<]*)<\/span>/g, '$1').replace(/<div class="thn">/g, '<div style="font-size:7.5px;font-weight:500;text-transform:none;letter-spacing:0">'));
          });
        };
      });
    });
  }

  // ---------- Amenities & Tolls ----------
  // Tolls: one amount per day = what the toll (FASTag) wallet was debited for that day, covering all tolls, coaches and services.
  //   Usually entered the next day from the wallet statement. For per-trip and per-km figures, a day's tolls are shared
  //   equally among that day's trips.
  // Amenities: nothing is typed per trip. Amenity cost of a trip = passengers (seats - seats left over, from the Trip Register)
  //   x the amenity budget (Rs per passenger) in effect on the trip's travel date (Masters > Amenity Budget, with effect from dates).
  function rateOn(d) { var b = null; (S.arates || []).forEach(function (r) { if (r.from_date <= d && (!b || r.from_date > b.from_date)) b = r; }); return b; }
  function pax(t) { var o = occ(t); return o ? o.sold : null; }
  function amenCost(t) { var p = pax(t), r = rateOn(t.travel_date); return p == null || !r ? null : Math.round(p * Number(r.rate) * 100) / 100; }
  function loadTolls(from, to) {
    if (S.noAmen) return Promise.resolve([]);
    return qAll(function () { return sb.from('toll_daily').select('*').gte('on_date', from).lte('on_date', to).order('on_date').order('id'); });
  }
  // A day's tolls shared equally among all that day's trips (every coach and service). Returns { trip id: share }.
  function tollShare(allTrips, tolls) {
    var n = {}, by = {}, out = {};
    allTrips.forEach(function (t) { if (t.status === 'completed') n[t.travel_date] = (n[t.travel_date] || 0) + 1; });
    tolls.forEach(function (x) { by[x.on_date] = Number(x.amount); });
    allTrips.forEach(function (t) { if (t.status === 'completed' && by[t.travel_date] != null) out[t.id] = by[t.travel_date] / n[t.travel_date]; });
    return out;
  }
  function shortCoach(id) { var r = (C(id) || {}).reg_no || ''; var all = S.coaches.map(function (c) { return c.reg_no.replace(/\s+/g, '').slice(0, -4); }); return all.length > 1 && all.every(function (x) { return x === all[0]; }) ? r.replace(/\s+/g, '').slice(-4) : r; }
  function amTripLabel(t) { return hhmm(depOf(t)) + ' · ' + tripRoute(t) + ' · ' + shortCoach(t.coach_id); }

  // Masters > Amenity Budget: Rs per passenger, with effect from a date. Only the Admin adds, corrects or removes.
  function vItems() {
    if (S.noAmen) { main.innerHTML = '<div class="row"><h2>Amenity Budget</h2></div>' + setupNote('Amenities &amp; Tolls'); return; }
    var l = (S.arates || []).slice().sort(function (a, b) { return a.from_date < b.from_date ? -1 : 1; }), td = today(), ed = S.arEdit || 0;
    main.innerHTML = '<div class="row"><h2>Amenity Budget</h2></div><p class="muted small" style="margin-top:-6px">Amenity budget in ₹ per passenger (water, snacks, blankets and so on). Each trip\'s amenity cost = passengers × the budget in effect on its travel date. Passengers = seats − seats left over, from the Trip Register. A new budget applies only from its date, so earlier costs stay the same. ' + (S.admin ? 'Only admins can add, correct or remove a budget.' : 'View only. To change the budget, ask an admin.') + '</p>' +
      '<div class="card"><div class="scroll"><table class="prt"><tr><th>With effect from</th><th>Till</th><th class="r">Budget<div class="thn">₹ per passenger</div></th><th>Note</th><th>Added by</th>' + (S.admin ? '<th></th>' : '') + '</tr>' +
      l.map(function (r, i) {
        var nx = l[i + 1], till = nx ? fmt(addDays(nx.from_date, -1), false, true) : 'Ongoing', cur = r.from_date <= td && (!nx || nx.from_date > td);
        if (S.admin && ed === r.id) return '<tr><td colspan="6"><form class="row prf" id="ar-ef" style="margin:0" novalidate><label class="fl">With effect from<input type="date" name="d" value="' + r.from_date + '"></label><label class="fl">₹ per passenger<input type="number" name="p" inputmode="decimal" min="0" step="0.01" value="' + Number(r.rate) + '"></label><label class="fl">Note<input name="n" maxlength="200" value="' + esc(r.note || '') + '" placeholder="Optional"></label><button class="btn sm">Save</button><button type="button" class="linkbtn" id="ar-ex">Cancel</button></form><p class="err" id="ar-eerr"></p></td></tr>';
        return '<tr' + (cur ? ' class="cur"' : '') + '><td class="nw"><b>' + esc(fmt(r.from_date, true, true)) + '</b>' + (cur ? ' <span class="tag t-ok">Now</span>' : r.from_date > td ? ' <span class="tag t-info">Upcoming</span>' : '') + '</td><td class="nw" data-l="Till">' + esc(till) + '</td><td class="r" data-l="Budget"><b>' + rate2(r.rate) + '</b><span class="sub"> per passenger</span></td><td data-l="Note">' + esc(r.note || '—') + '</td><td class="sub" data-l="Added by">' + esc((r.created_by || '').split('@')[0] || '—') + '</td>' +
          (S.admin ? '<td class="r nw"><button type="button" class="iconbtn" data-are="' + r.id + '">Correct</button> <button type="button" class="iconbtn del" data-ard="' + r.id + '">Remove</button></td>' : '') + '</tr>';
      }).join('') + '</table></div>' + (l.length ? '' : '<p class="empty">No amenity budget yet. ' + (S.admin ? 'Add the first one below.' : 'Only an admin can add one.') + '</p>') +
      (S.admin ? '<form class="row prf prn" id="ar-nf" style="margin:12px 0 0" novalidate><b class="prl">New budget</b><label class="fl">₹ per passenger<input type="number" name="p" inputmode="decimal" min="0" step="0.01" placeholder="e.g. 25"></label><label class="fl">With effect from<input type="date" name="d" value="' + td + '"></label><label class="fl">Note<input name="n" maxlength="200" placeholder="Optional"></label><button class="btn g sm">Add budget</button></form><p class="err" id="ar-nerr"></p>' : '') + '</div>';
    if (!S.admin) return;
    var read = function (f) { var p = Number(String(f.p.value).replace(/[,\s₹]/g, '')), d = f.d.value; return { p: p, d: d, n: f.n.value.trim() || null, err: f.p.value === '' || !(p >= 0 && p < 100000) ? 'Enter the budget in ₹ per passenger (for example 25).' : !/^\d{4}-\d{2}-\d{2}$/.test(d) ? 'Choose the "with effect from" date.' : '' }; };
    var dupE = function (el) { return function (e) { $(el).textContent = /duplicate|unique|_uq/i.test(e.message || '') ? 'There is already a budget from that date. Use Correct on that line instead.' : friendly(e); }; };
    $('ar-nf').addEventListener('submit', function (e) {
      e.preventDefault(); var r = read(this); $('ar-nerr').textContent = r.err; if (r.err) return;
      if (l.some(function (x) { return x.from_date === r.d; })) { $('ar-nerr').textContent = 'There is already a budget from ' + fmt(r.d, false, true) + '. Use Correct on that line instead.'; return; }
      q(sb.from('amenity_rates').insert({ rate: r.p, from_date: r.d, note: r.n }).select()).then(loadRef).then(function () { toast('Budget ' + rate2(r.p) + ' per passenger from ' + fmt(r.d, false, true)); route_(); }).catch(dupE('ar-nerr'));
    });
    main.querySelectorAll('[data-are]').forEach(function (b) { b.onclick = function () { S.arEdit = +b.dataset.are; vItems(); }; });
    if ($('ar-ex')) $('ar-ex').onclick = function () { S.arEdit = 0; vItems(); };
    if ($('ar-ef')) $('ar-ef').addEventListener('submit', function (e) {
      e.preventDefault(); var r = read(this); $('ar-eerr').textContent = r.err; if (r.err) return;
      q(sb.from('amenity_rates').update({ rate: r.p, from_date: r.d, note: r.n }).eq('id', ed).select()).then(function (x) { if (!x || !x.length) throw new Error('permission denied'); S.arEdit = 0; return loadRef(); }).then(function () { toast('Budget corrected'); route_(); }).catch(dupE('ar-eerr'));
    });
    main.querySelectorAll('[data-ard]').forEach(function (b) { b.onclick = function () {
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Sure? Tap to remove'; b.classList.add('sure'); toast('Removing a budget changes the amenity cost of trips in its dates.', true); setTimeout(function () { if (b.isConnected && b.dataset.sure === '1') { b.dataset.sure = ''; b.textContent = 'Remove'; b.classList.remove('sure'); } }, 6000); return; }
      b.disabled = true;
      q(sb.from('amenity_rates').delete().eq('id', +b.dataset.ard).select()).then(function (x) { if (!x || !x.length) throw new Error('permission denied'); return loadRef(); }).then(function () { toast('Budget removed'); route_(); }).catch(function (e) { b.disabled = false; toast(friendly(e), true); });
    }; });
  }

  // Operations > Amenities & Tolls: any dates (same date bar as the reports; opens on yesterday, because the wallet
  // statement for a day is usually ready the next morning). Tolls are entered day by day in the "Tolls by day" table.
  function vAmen() {
    if (S.noAmen) { main.innerHTML = '<div class="row"><h2>Amenities &amp; Tolls</h2></div>' + setupNote('Amenities &amp; Tolls'); return; }
    var y = addDays(today(), -1), A = S.am || (S.am = { from: y, to: y }), from = A.from, to = A.to, nd = Math.round((parse(to) - parse(from)) / 864e5) + 1;
    return fresh(Promise.all([loadTrips(from, to), loadTolls(from, to)])).then(function (r) {
      var trips = r[0].filter(function (t) { return t.status === 'completed'; }), tol = {};
      r[1].forEach(function (x) { tol[x.on_date] = x; });
      sortTrips(trips);
      var amSum = function (l) { return l.reduce(function (n, t) { return n + (amenCost(t) || 0); }, 0); };
      var days = []; for (var x = from; x <= to; x = addDays(x, 1)) days.push(x);
      var tl = r[1].reduce(function (n, x) { return n + Number(x.amount); }, 0), am = amSum(trips), nPax = trips.reduce(function (n, t) { return n + (pax(t) || 0); }, 0);
      var noPax = trips.filter(function (t) { return pax(t) == null; }), miss = days.filter(function (d) { return !tol[d] && d < today() && trips.some(function (t) { return t.travel_date === d; }); });
      // ----- tolls, one line per day -----
      var tollRow = function (d) {
        var tx = trips.filter(function (t) { return t.travel_date === d; }), t0 = tol[d], ed = A.tEdit === d, a = amSum(tx), v = t0 ? Number(t0.amount) : 0;
        var cell = t0 && !ed ? '<b>' + rate2(t0.amount) + '</b>' + (t0.remarks ? '<div class="sub">' + esc(t0.remarks) + '</div>' : '') + '<div class="sub">by ' + esc(sgWho(null, t0.updated_by || t0.created_by)) + '</div>'
          : S.ro || d > today() ? (d < today() && tx.length ? '<span class="tag t-warn">Not entered</span>' : '<span class="sub">—</span>')
          : '<form class="tlrow" data-tld="' + d + '" novalidate><input name="a" type="number" inputmode="decimal" min="0" step="any" placeholder="₹ debited" aria-label="Amount debited on ' + esc(fmt(d, true)) + '" value="' + (t0 ? v : '') + '"><input name="r" maxlength="300" placeholder="Remarks (optional)" aria-label="Remarks" value="' + esc(t0 ? t0.remarks || '' : '') + '"><button class="btn sm">' + (t0 ? 'Save' : 'Save tolls') + '</button>' + (t0 ? '<button type="button" class="linkbtn" data-tlx="1">Cancel</button>' : '') + '</form>';
        return '<tr' + (!t0 && d < today() && tx.length ? ' class="tlmiss"' : '') + '><td class="nw"><b>' + esc(fmt(d, true)) + '</b></td><td class="r">' + tx.length + '</td><td class="tlc">' + cell + '<p class="err" id="tl-err-' + d + '"></p></td>' +
          '<td class="r">' + (a ? rup(a) : '—') + '</td><td class="r"><b>' + (v + a ? rup(v + a) : '—') + '</b></td><td class="r">' + (tx.length && (t0 || a) ? rup((v + a) / tx.length) : '—') + '</td>' +
          '<td class="r nw">' + (t0 && !ed && !S.ro ? '<button type="button" class="iconbtn" data-tle="' + d + '">Correct</button> <button type="button" class="iconbtn del" data-tldel="' + t0.id + '">Remove</button>' : '') + '</td></tr>';
      };
      var tollCard = '<div class="card amtoll scroll"><h3>Tolls by day</h3><p class="muted small" style="margin-top:-4px">One amount per day: what the toll (FASTag) wallet was debited for that day, covering all tolls, all coaches and all services. Today\'s debit is usually known tomorrow.</p>' +
        '<table class="tlt"><tr><th>Date</th><th class="r">Trips</th><th>Tolls (wallet debit)</th><th class="r">Amenities</th><th class="r">Total</th><th class="r">Per trip</th><th></th></tr>' + days.slice().reverse().map(tollRow).join('') +
        (nd > 1 ? '<tr class="total"><td>Total</td><td class="r">' + trips.length + '</td><td>' + rup(tl) + '</td><td class="r">' + rup(am) + '</td><td class="r">' + rup(tl + am) + '</td><td class="r">' + (trips.length ? rup((tl + am) / trips.length) : '—') + '</td><td></td></tr>' : '') + '</table></div>';
      // ----- amenities: worked out from passengers -----
      var rt = rateOn(to);
      var amCard = '<div class="card"><h3>Amenities by trip</h3><p class="muted small" style="margin-top:-4px">' + (rt ? 'Budget <b>' + rate2(rt.rate) + ' per passenger</b> (with effect from ' + esc(fmt(rt.from_date, false, true)) + '). ' : '') + 'Amenity cost = passengers × the budget in effect on the travel date. Passengers = seats − seats left over, from the Trip Register. Nothing to type here.</p>' +
        (trips.some(function (t) { return !rateOn(t.travel_date); }) ? '<div class="warn" style="margin-bottom:10px">⚠ Some of these dates have no amenity budget in effect. ' + (S.admin ? 'Add one in <a href="#items">Masters &gt; Amenity Budget</a>.' : 'An admin can add it in Masters &gt; Amenity Budget.') + '</div>' : '') +
        (trips.length ? '<div class="scroll"><table><tr><th>Date</th><th>Trip</th><th>Service no.</th><th class="r">Seats</th><th class="r">Passengers</th><th class="r">Budget</th><th class="r">Amenity cost</th></tr>' + trips.map(function (t) {
          var p = pax(t), c = amenCost(t), rr = rateOn(t.travel_date);
          return '<tr><td class="nw">' + esc(fmt(t.travel_date, true)) + '</td><td class="nw"><b>' + esc(amTripLabel(t)) + '</b></td><td class="sub">' + esc(tripCode(t)) + '</td><td class="r">' + (seatsOf(t) || '—') + '</td><td class="r">' + (p == null ? '<span class="tag t-warn">Seats left over not entered</span>' + (S.ro ? '' : ' <a class="iconbtn" href="#add/' + t.id + '">Fix</a>') : p) + '</td><td class="r">' + (rr ? rate2(rr.rate) : '—') + '</td><td class="r"><b>' + (c == null ? '—' : rup(c)) + '</b></td></tr>';
        }).join('') + '<tr class="total"><td>Total</td><td></td><td></td><td></td><td class="r">' + nPax + '</td><td></td><td class="r">' + rup(am) + '</td></tr></table></div>' : '<p class="empty">No trips in these dates.</p>') + '</div>';
      main.innerHTML = '<div class="row"><h2>Amenities &amp; Tolls</h2><span class="sp"></span>' + rangeBar('am', from, to) + '</div>' +
        '<p class="muted small" style="margin-top:-6px"><b>' + esc(rangeLabel(from, to)) + '</b> (' + nd + ' day' + (nd > 1 ? 's' : '') + '). Tolls: one amount per day (the wallet debit). Amenities: worked out from passengers × the amenity budget. ' + (S.ro ? 'View only.' : 'Reports &gt; Amenities &amp; Tolls has the breakdowns, with Excel and PDF.') + '</p>' +
        '<div class="grid k4">' + kpi(rup(tl + am), 'Total spent') + kpi(miss.length && !tl ? '<span style="color:var(--amber)">Not entered</span>' : rup(tl), 'Tolls (wallet debit)') + kpi(rup(am), 'Amenities (' + nPax.toLocaleString('en-IN') + ' passengers)') + kpi(trips.length && (tl || am) ? rup((tl + am) / trips.length) : '—', 'Per trip (' + trips.length + ' trip' + (trips.length === 1 ? '' : 's') + ')') + '</div>' +
        (miss.length ? '<div class="warn" style="margin-bottom:14px">⚠ Tolls not entered for ' + miss.slice(0, 6).map(function (d) { return fmt(d, true); }).join(', ') + (miss.length > 6 ? ' and ' + (miss.length - 6) + ' more days' : '') + '.</div>' : '') +
        (noPax.length ? '<div class="warn" style="margin-bottom:14px">⚠ ' + noPax.length + ' trip' + (noPax.length > 1 ? 's have' : ' has') + ' no seats left over entered, so ' + (noPax.length > 1 ? 'their' : 'its') + ' amenity cost is not counted.</div>' : '') +
        tollCard + amCard;
      bindRange('am', function (f, t) { A.from = f; A.to = t; A.tEdit = null; });
      if (S.ro) return;
      main.querySelectorAll('[data-tle]').forEach(function (b) { b.onclick = function () { A.tEdit = b.dataset.tle; vAmen(); }; });
      main.querySelectorAll('[data-tlx]').forEach(function (b) { b.onclick = function () { A.tEdit = null; vAmen(); }; });
      main.querySelectorAll('[data-tldel]').forEach(function (b) { b.onclick = function () {
        if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Sure? Tap to remove'; b.classList.add('sure'); setTimeout(function () { if (b.isConnected && b.dataset.sure === '1') { b.dataset.sure = ''; b.textContent = 'Remove'; b.classList.remove('sure'); } }, 5000); return; }
        b.disabled = true;
        q(sb.from('toll_daily').delete().eq('id', +b.dataset.tldel).select()).then(function (x) { if (!x || !x.length) throw new Error('permission denied'); toast('Tolls removed'); route_(); }).catch(function (e) { b.disabled = false; toast(friendly(e), true); });
      }; });
      main.querySelectorAll('[data-tld]').forEach(function (f) { f.addEventListener('submit', function (e) {
        e.preventDefault();
        var d = f.dataset.tld, t0 = tol[d], v = f.a.value, amt = Number(String(v).replace(/[₹,\s]/g, '')), el = $('tl-err-' + d), btn = f.querySelector('button');
        if (v === '' || !(amt >= 0)) { el.textContent = 'Enter the amount debited in ₹.'; return; }
        var row = { on_date: d, amount: amt, remarks: f.r.value.trim() || null };
        btn.disabled = true;
        q(t0 ? sb.from('toll_daily').update(row).eq('id', t0.id).select() : sb.from('toll_daily').insert(row).select()).then(function (x) {
          if (!x || !x.length) throw new Error('permission denied');
          toast('Tolls ' + rate2(amt) + ' saved for ' + fmt(d, true)); A.tEdit = null; S.dirty = false; return vAmen();
        }).catch(function (er) { btn.disabled = false; el.textContent = /duplicate|_uq|unique/i.test(er.message || '') ? 'Tolls for this day are already entered. Refresh the page to see them.' : /toll_daily/i.test(er.message || '') && /exist|schema|relation/i.test(er.message || '') ? 'Run the latest pilots.sql in Supabase first.' : friendly(er); });
      }); });
    });
  }

  // Reports > Amenities & Tolls: totals for any dates. Tolls (daily wallet debits) are shared equally among each day's
  // trips for coaches, routes and per trip; amenities = passengers x budget for each trip.
  function vAmenR() {
    if (S.noAmen) { main.innerHTML = '<div class="row"><h2>Amenities &amp; Tolls</h2></div>' + setupNote('Amenities &amp; Tolls'); return; }
    var O = S.amr || (S.amr = { from: monthStart(today()), to: monthEnd(today()), coach: [] }), from = O.from, to = O.to, nd = Math.round((parse(to) - parse(from)) / 864e5) + 1;
    return fresh(Promise.all([loadTrips(from, to), loadTolls(from, to)])).then(function (r) {
      var has = function (l, v) { return !l.length || l.indexOf(String(v)) >= 0; };
      var all = r[0].filter(function (t) { return t.status === 'completed'; }), tolls = r[1], TS = tollShare(all, tolls), tollOn = {};
      tolls.forEach(function (x) { tollOn[x.on_date] = Number(x.amount); });
      var cf = O.coach.length > 0, trips = all.filter(function (t) { return has(O.coach, t.coach_id); });
      sortTrips(trips);
      var by = nd <= 31 ? 'day' : nd <= 124 ? 'week' : 'month', pk = function (d) { return by === 'week' ? weekStart(d) : by === 'month' ? monthStart(d) : d; };
      var pl = by === 'week' ? function (k) { var a = k < from ? from : k, e = addDays(k, 6); e = e > to ? to : e; return a === e ? fmt(a, true) : fmt(a) + ' – ' + fmt(e); } : by === 'month' ? function (k) { return monthName(k); } : function (k) { return fmt(k, true); };
      var blank = function (k, label) { return { key: k, label: label, t: 0, a: 0, n: 0, p: 0, np: 0 }; };
      var addT = function (o, t) { var c = amenCost(t), p = pax(t); o.n++; o.t += TS[t.id] || 0; if (c != null) o.a += c; if (p != null) o.p += p; else o.np++; };
      // All coaches: tolls are the full daily amounts (also days without trips). Chosen coaches: their trips' shares.
      var P = {}; trips.forEach(function (t) { var k = pk(t.travel_date); addT(P[k] || (P[k] = blank(k, pl(k))), t); });
      if (!cf) { Object.keys(P).forEach(function (k) { P[k].t = 0; }); tolls.forEach(function (x) { var k = pk(x.on_date); (P[k] || (P[k] = blank(k, pl(k)))).t += Number(x.amount); }); }
      var periods = Object.keys(P).sort().map(function (k) { var o = P[k]; o.tot = o.t + o.a; return o; });
      var tot = periods.reduce(function (o, x) { o.t += x.t; o.a += x.a; o.n += x.n; o.p += x.p; o.np += x.np; return o; }, blank('', 'Total')); tot.tot = tot.t + tot.a;
      var mk = function (keyOf, labelOf) { var m = {}; trips.forEach(function (t) { var k = keyOf(t); addT(m[k] || (m[k] = blank(k, labelOf(k))), t); }); return Object.keys(m).sort().map(function (k) { var o = m[k]; o.tot = o.t + o.a; return o; }); };
      var byCoach = mk(function (t) { return t.coach_id; }, function (k) { return (C(+k) || {}).reg_no || '?'; }), byRoute = mk(function (t) { return tripRoute(t); }, function (k) { return k; });
      var bySvc = mk(function (t) { return hhmm(depOf(t)) + '|' + tripRoute(t); }, function (k) { var p = k.split('|'); return p[0] + ' · ' + p[1]; });
      var missDays = []; for (var x = from; x <= to && x < today(); x = addDays(x, 1)) if (tollOn[x] == null && all.some(function (t) { return t.travel_date === x; })) missDays.push(x);
      var noRate = trips.filter(function (t) { return pax(t) != null && !rateOn(t.travel_date); }).length;
      var perTrip = function (v, n) { return n ? rup(v / n) : '—'; };
      var mh = '<th class="r">Trips</th><th class="r">Passengers</th><th class="r">Tolls</th><th class="r">Amenities</th><th class="r">Total</th><th class="r">Per trip</th></tr>';
      var cells = function (o) { return '<td class="r">' + o.n + '</td><td class="r">' + o.p + (o.np ? '<div class="sub">' + o.np + ' trip' + (o.np > 1 ? 's' : '') + ' not entered</div>' : '') + '</td><td class="r">' + (o.t ? rup(o.t) : '—') + '</td><td class="r">' + (o.a ? rup(o.a) : '—') + '</td><td class="r"><b>' + rup(o.tot) + '</b></td><td class="r">' + perTrip(o.tot, o.n) + '</td>'; };
      var perHtml = '<table><tr><th>' + (by === 'day' ? 'Date' : by === 'week' ? 'Week (Mon–Sun)' : 'Month') + '</th>' + mh + periods.map(function (o) {
        var miss = by === 'day' && !cf && tollOn[o.key] == null && o.n && o.key < today();
        return '<tr><td>' + esc(o.label) + (miss ? ' <span class="tag t-warn">Tolls not entered</span>' : '') + '</td>' + cells(o) + '</tr>';
      }).join('') + '<tr class="total"><td>Total</td>' + cells(tot) + '</tr></table>';
      var grpHtml = function (first, list) { return '<table><tr><th>' + first + '</th>' + mh + list.map(function (o) { return '<tr><td class="nw">' + esc(o.label) + '</td>' + cells(o) + '</tr>'; }).join('') + '</table>'; };
      var coachHtml = grpHtml('Coach', byCoach), routeHtml = grpHtml('Route', byRoute), svcHtml = grpHtml('Service', bySvc);
      var any = tot.tot > 0 || trips.length;
      var note = 'Tolls are the daily wallet debits; for coaches, routes, services and per trip they are shared equally among each day\'s trips. Amenities = passengers (seats − seats left over) × the amenity budget per passenger in effect on the travel date. Per trip = amount ÷ trips run in the Trip Register.';
      var h = '<div class="row"><h2>Amenities &amp; Tolls</h2><span class="sp"></span>' + rangeBar('amr', from, to) + '</div>' +
        '<div class="row">' + msel('amc', S.coaches, O.coach, function (c) { return c.reg_no; }, 'All coaches', 'coaches') + (cf ? '<button type="button" class="linkbtn" id="amr-clear">Clear filters</button>' : '') + '<span class="sp"></span>' +
        '<button class="btn g" id="am-dl"' + (any ? '' : ' disabled title="Nothing in these dates"') + '>Download Excel</button><button class="btn" id="am-pdf"' + (any ? '' : ' disabled title="Nothing in these dates"') + '>Download PDF</button></div>' +
        '<p class="muted small" style="margin-top:-6px"><b>' + esc(rangeLabel(from, to)) + '</b> (' + nd + ' day' + (nd > 1 ? 's' : '') + '). ' + esc(note) + '</p>' +
        '<div class="grid k4">' + kpi(rup(tot.tot), 'Total spent') + kpi(rup(tot.t), 'Tolls' + (cf ? ' (share of these coaches)' : '')) + kpi(rup(tot.a), 'Amenities') + kpi(perTrip(tot.tot, tot.n), 'Per trip run (' + tot.n + ' trips)') + '</div>' +
        '<div class="grid k4">' + kpi(perTrip(tot.t, tot.n), 'Tolls per trip') + kpi(tot.p.toLocaleString('en-IN'), 'Passengers') + kpi(tot.p ? rate2(tot.a / tot.p) : '—', 'Amenities per passenger') + kpi(missDays.length ? '<span style="color:var(--amber)">' + missDays.length + '</span>' : '0', 'Days with trips but tolls not entered') + '</div>' +
        (missDays.length ? '<div class="warn" style="margin-bottom:10px">⚠ Tolls not entered for ' + missDays.slice(0, 6).map(function (x) { return fmt(x, true); }).join(', ') + (missDays.length > 6 ? ' and ' + (missDays.length - 6) + ' more days' : '') + '. Add them in <a href="#amen">Operations &gt; Amenities &amp; Tolls</a>.</div>' : '') +
        (tot.np ? '<div class="warn" style="margin-bottom:10px">⚠ ' + tot.np + ' trip' + (tot.np > 1 ? 's have' : ' has') + ' no seats left over entered, so ' + (tot.np > 1 ? 'their' : 'its') + ' amenities are not counted. Add it from the <a href="#trips">Trip Register</a>.</div>' : '') +
        (noRate ? '<div class="warn" style="margin-bottom:10px">⚠ ' + noRate + ' trip' + (noRate > 1 ? 's are' : ' is') + ' before the first amenity budget date, so ' + (noRate > 1 ? 'their' : 'its') + ' amenities are not counted.' + (S.admin ? ' See <a href="#items">Masters &gt; Amenity Budget</a>.' : '') + '</div>' : '');
      if (!any) h += '<div class="card"><p class="empty">No trips or tolls in these dates.</p></div>';
      else h += '<div class="card scroll"><h3>' + (by === 'day' ? 'Day by day' : by === 'week' ? 'Week by week' : 'Month by month') + '</h3>' + perHtml + '</div>' +
        '<div class="card scroll"><h3>By coach</h3>' + coachHtml + '</div><div class="card scroll"><h3>By route</h3>' + routeHtml + '</div><div class="card scroll"><h3>By service</h3>' + svcHtml + '</div>';
      main.innerHTML = h;
      bindRange('amr', function (f, t) { O.from = f; O.to = t; });
      bindMsel('amc', function (v) { O.coach = v; route_(); });
      if ($('amr-clear')) $('amr-clear').onclick = function (e) { e.preventDefault(); O.coach = []; route_(); };
      var flt = dlFilters('am').filters, r2 = function (v) { return Math.round(v * 100) / 100; };
      if ($('am-dl')) $('am-dl').onclick = function () {
        var head = ['Trips', 'Passengers', 'Tolls (Rs)', 'Amenities (Rs)', 'Total (Rs)', 'Per trip (Rs)'], line = function (o, label) { return [label, o.n, o.p, r2(o.t), r2(o.a), r2(o.tot), o.n ? r2(o.tot / o.n) : '']; };
        var out = [['Amenities & Tolls · ' + rangeLabel(from, to) + (flt.length ? ' · ' + flt.join(' · ') : '')], ['Generated on ' + genStamp() + ' by ' + S.email], [note], [],
          [by === 'day' ? 'Date' : by === 'week' ? 'Week starting' : 'Month'].concat(head)];
        periods.forEach(function (o) { out.push(line(o, o.key)); }); out.push(line(tot, 'Total'));
        out.push([], ['Coach'].concat(head)); byCoach.forEach(function (o) { out.push(line(o, o.label)); });
        out.push([], ['Route'].concat(head)); byRoute.forEach(function (o) { out.push(line(o, o.label)); });
        out.push([], ['Service'].concat(head)); bySvc.forEach(function (o) { out.push(line(o, o.label)); });
        out.push([], ['Daily tolls (wallet debit)'], ['Date', 'Day', 'Amount (Rs)', 'Trips that day', 'Remarks', 'Entered by']); tolls.forEach(function (x) { out.push([x.on_date, DOW[parse(x.on_date).getUTCDay()], Number(x.amount), all.filter(function (t) { return t.travel_date === x.on_date; }).length, x.remarks || '', x.updated_by || x.created_by || '']); });
        out.push([], ['Amenity budget'], ['With effect from', 'Rs per passenger', 'Note']); (S.arates || []).forEach(function (a) { out.push([a.from_date, Number(a.rate), a.note || '']); });
        out.push([], ['Trip details'], ['Travel date', 'Day', 'Departure', 'Service no.', 'Route', 'Coach', 'Seats', 'Seats left over', 'Passengers', 'Budget (Rs per passenger)', 'Amenities (Rs)', 'Tolls share (Rs)', 'Total (Rs)']);
        trips.forEach(function (t) { var p = pax(t), rt = rateOn(t.travel_date), c = amenCost(t), s = TS[t.id]; out.push([t.travel_date, DOW[parse(t.travel_date).getUTCDay()], hhmm(depOf(t)), tripCode(t), tripRoute(t), (C(t.coach_id) || {}).reg_no, seatsOf(t) || '', t.seats_left == null ? '' : t.seats_left, p == null ? '' : p, rt ? Number(rt.rate) : '', c == null ? '' : c, s == null ? '' : r2(s), r2((c || 0) + (s || 0))]); });
        csv('EVGO-amenities-tolls-' + from + '-to-' + to + (flt.length ? '-filtered' : '') + '.csv', out);
      };
      if ($('am-pdf')) $('am-pdf').onclick = function () {
        openPdf(function (w, logo) {
          var t = function (v) { return v.replace('<table>', '<table class="t">').replace(/<div class="sub">/g, '<div class="m">').replace(/<tr class="total">/g, '<tr class="tot">').replace(/ ?<span class="tag[^"]*">([^<]*)<\/span>/g, ' ($1)'); };
          var tollTab = tolls.length ? '<h2>Daily tolls (wallet debit)</h2><table class="t tl"><thead><tr><th>Date</th><th class="r">Amount</th><th class="r">Trips</th><th class="r">Per trip</th><th>Remarks</th></tr></thead><tbody>' + tolls.map(function (x) { var n = all.filter(function (tr) { return tr.travel_date === x.on_date; }).length; return '<tr><td class="nw">' + esc(fmt(x.on_date, true)) + '</td><td class="r">' + rate2(x.amount) + '</td><td class="r">' + n + '</td><td class="r">' + perTrip(Number(x.amount), n) + '</td><td>' + esc(x.remarks || '') + '</td></tr>'; }).join('') + '</tbody></table>' : '';
          var rates = (S.arates || []).slice().sort(function (a, b) { return a.from_date < b.from_date ? -1 : 1; }).filter(function (a, i, l) { var nx = l[i + 1]; return a.from_date <= to && (!nx || nx.from_date > from); });
          var body = pdfTop(logo, 'Amenities & Tolls Statement', (flt.length ? 'Filtered · ' : '') + rangeLabel(from, to) + ' (' + nd + ' day' + (nd > 1 ? 's' : '') + ')', [['Generated on', genStamp()], ['Prepared by', S.email]]) +
            (flt.length ? '<p class="m" style="margin:10px 0 0">' + esc(flt.join(' · ')) + '</p>' : '') +
            '<div class="kp"><div><span>Total spent</span><b>' + rup(tot.tot) + '</b><i>' + perTrip(tot.tot, tot.n) + ' per trip</i></div><div><span>Tolls</span><b>' + rup(tot.t) + '</b><i>' + (missDays.length ? missDays.length + ' days not entered' : 'wallet debits') + '</i></div><div><span>Amenities</span><b>' + rup(tot.a) + '</b><i>' + tot.p.toLocaleString('en-IN') + ' passengers</i></div><div><span>Trips run</span><b>' + tot.n + '</b><i>Trip Register</i></div></div>' +
            '<div class="words"><span>Total in words</span>' + esc(inrWords(tot.tot)) + '</div>' +
            (rates.length ? '<p class="m" style="margin:8px 0 0">Amenity budget: ' + esc(rates.map(function (a) { return rate2(a.rate) + ' per passenger from ' + fmt(a.from_date, false, true); }).join('; ')) + '</p>' : '') +
            '<h2>' + (by === 'day' ? 'Day by day' : by === 'week' ? 'Week by week' : 'Month by month') + '</h2>' + t(perHtml) + '<h2>By coach</h2>' + t(coachHtml) + '<h2>By route</h2>' + t(routeHtml) + '<h2>By service</h2>' + t(svcHtml) +
            '<div class="keep"><p class="note">' + esc(note) + '</p>' + pdfSign([['Prepared by', 'Command Center'], ['Checked by', 'Operations'], ['Approved by', 'Authorised signatory']]) + '</div>' + tollTab +
            '<footer><span>EVGO Private Limited · Amenities &amp; Tolls · ' + esc(rangeLabel(from, to)) + '</span><span>Computer-generated statement</span></footer>';
          pdfOut(w, 'EVGO Amenities Tolls ' + from + ' to ' + to, body);
        });
      };
    });
  }

  // ---------- Profit & Loss: GST & commission, expenses, coach loans (EMI) ----------
  // Only the Admin enters these; everyone else who can sign in views them.
  // Net revenue of a trip = collection / (1 + GST %) - commission % of that fare excluding GST (rates with effect from dates).
  // Expenses: counted on their date, or spread evenly over N months from their date (spread_months).
  // EMIs: interest is an expense; principal is loan repayment (cash flow). Each EMI is spread over the days of its month.
  function revOn(kind, d) { var b = null; (S.rrates || []).forEach(function (r) { if (r.kind === kind && r.from_date <= d && (!b || r.from_date > b.from_date)) b = r; }); return b; }
  function netRev(t) {
    if (t.collection == null) return null;
    var g = Number(t.collection), rg = revOn('gst', t.travel_date), rc = revOn('commission', t.travel_date), gst = rg ? Number(rg.value) : 0, cm = rc ? Number(rc.value) : 0;
    var fare = g / (1 + gst / 100);
    return { gross: g, gst: g - fare, fare: fare, comm: fare * cm / 100, noG: !rg, noC: !rc };
  }
  function HD(id) { for (var i = 0; i < (S.heads || []).length; i++) if (S.heads[i].id === id) return S.heads[i]; return null; }
  function headsOf(kind) { return (S.heads || []).filter(function (h) { return h.kind === kind; }).sort(function (a, b) { return a.sort - b.sort || a.name.localeCompare(b.name); }); }
  function nDays(f, t) { return Math.round((parse(t) - parse(f)) / 864e5) + 1; }
  function overlap(a1, a2, b1, b2) { var s = a1 > b1 ? a1 : b1, e = a2 < b2 ? a2 : b2; return s > e ? 0 : nDays(s, e); }
  // Same day N months later (31 Jan + 1 month = 28/29 Feb).
  function plusMonths(s, n) { var y = +s.slice(0, 4), m = +s.slice(5, 7) - 1 + n, d = +s.slice(8); y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return y + '-' + pad(m + 1) + '-' + pad(Math.min(d, last)); }
  function expEnd(e) { return Number(e.spread_months) ? addDays(plusMonths(e.on_date, Number(e.spread_months)), -1) : e.on_date; }
  // Monthly expenses (repeat_monthly): the amount is per month from on_date ("with effect from") until until_date, or until the
  // day before a newer monthly entry for the same head and coach (e._next, set in loadExp). Each month is counted on the same
  // day of the month (spread_months 0) or spread over that month's days (spread_months 1).
  function expStop(e) { var s = e.until_date || null; if (e._next) { var n = addDays(e._next, -1); if (!s || n < s) s = n; } return s; }
  function expIn(e, f, t) {
    if (!e.repeat_monthly) { var e2 = expEnd(e); return Number(e.amount) * overlap(e.on_date, e2, f, t) / nDays(e.on_date, e2); }
    var stop = expStop(e), tt = stop && stop < t ? stop : t, sum = 0, a = Number(e.amount);
    for (var k = 0; k < 1200; k++) {
      var d = plusMonths(e.on_date, k); if (d > tt) break;
      var pe = addDays(plusMonths(e.on_date, k + 1), -1); if (pe < f) continue;
      if (Number(e.spread_months)) sum += a * overlap(d, pe < tt ? pe : tt, f, t) / nDays(d, pe); else if (d >= f) sum += a;
    }
    return sum;
  }
  // Interest is an expense as it builds up day by day: each EMI's interest covers the days after the previous EMI (or the
  // loan start date) up to its due date, so a loan started on 20 Nov already carries interest for 20-30 Nov.
  // Principal is loan repayment (cash flow, not an expense).
  // Principal is spread the same way, so every day carries its share and each month adds up to its EMIs.
  function emiPart(m, f, t, k) { var a = addDays(m.acc_from || plusMonths(m.due_date, -1), 1), b = m.due_date; if (a > b) a = b; return Number(m[k]) * overlap(a, b, f, t) / nDays(a, b); }
  function emiInt(m, f, t) { return emiPart(m, f, t, 'interest'); }
  function emiPrin(m, f, t) { return emiPart(m, f, t, 'principal'); }
  function emiIn(m, f, t, k) { return k === 'interest' ? emiInt(m, f, t) : emiPrin(m, f, t); }
  // Each EMI's interest period starts the day after the previous EMI of the same loan (the first one: the loan start date).
  function emiPeriods(emis) {
    var by = {}; emis.forEach(function (m) { (by[m.loan_id] = by[m.loan_id] || []).push(m); });
    Object.keys(by).forEach(function (k) { var l = (S.loans || []).filter(function (x) { return String(x.id) === k; })[0], list = by[k].sort(function (a, b) { return a.due_date < b.due_date ? -1 : 1; });
      list.forEach(function (m, i) { m.acc_from = i ? list[i - 1].due_date : l ? addDays(loanStart(l), -1) : plusMonths(m.due_date, -1); }); });
    return emis;
  }
  function spreadLabel(n) { n = Number(n); return !n ? 'Only this date' : n === 1 ? '1 month' : n + ' months'; }
  function loanLabel(l) { return loanName(l); }
  function loadFin() {
    S.noFin = false;
    return Promise.all([
      q(sb.from('pl_rates').select('*').order('from_date')),
      q(sb.from('expense_heads').select('*').order('sort').order('id')),
      q(sb.from('coach_loans').select('*').order('id'))
    ]).then(function (r) { S.rrates = r[0]; S.heads = r[1]; S.loans = r[2]; }, function () { S.noFin = true; S.rrates = []; S.heads = []; S.loans = []; });
  }
  function loadExp(to) { return qAll(function () { return sb.from('fleet_expenses').select('*').order('on_date')  /* all rows: a later monthly entry ends the earlier one */.order('id'); }).then(function (l) {
    var last = {}; l.forEach(function (e) { e._next = null; if (!e.repeat_monthly) return; var k = e.head_id + '/' + (e.coach_id || ''), p = last[k]; if (p && p.on_date < e.on_date) p._next = e.on_date; last[k] = e; }); return l; }); }
  function loadEmis() { return qAll(function () { return sb.from('loan_emis').select('*').order('due_date').order('id'); }).then(emiPeriods); }
  function finGate(title) {
    if (!S.money) { location.hash = '#home'; return true; }
    if (S.noFin) { main.innerHTML = '<div class="row"><h2>' + title + '</h2></div>' + setupNote(title); return true; }
    return false;
  }
  function rupS(n) { return n == null ? '—' : (n < -0.5 ? '− ' : '') + rup(Math.abs(n)); }
  function pct2(n) { return Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + '%'; }
  function sureBtn(b, label, go) {
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Sure? Tap to remove'; b.classList.add('sure'); setTimeout(function () { if (b.isConnected && b.dataset.sure === '1') { b.dataset.sure = ''; b.textContent = label; b.classList.remove('sure'); } }, 5000); return; }
    b.disabled = true; go();
  }
  function numIn(v) { return Number(String(v == null ? '' : v).replace(/[₹,\s%]/g, '')); }

  // Masters > GST & Commission: two separate lists, each with its own "with effect from" dates. Admin only.
  function vRev() {
    if (finGate(S.ratePage === 'maint' ? 'Vehicle Maintenance Rate' : 'GST &amp; Commission')) return;
    var td = today(), ed = S.rrEdit || 0;
    var g0 = revOn('gst', td), c0 = revOn('commission', td), g = g0 ? Number(g0.value) : 5, c = c0 ? Number(c0.value) : 10, fare = 1000 / (1 + g / 100), cm = fare * c / 100;
    var card = function (kind, title, what, eg) {
      var mt = kind === 'maint', U = mt ? '₹ per km' : '%', show = function (v) { return mt ? rate2(v) + ' per km' : pct2(v); };
      var l = (S.rrates || []).filter(function (r) { return r.kind === kind; }).sort(function (a, b) { return a.from_date < b.from_date ? -1 : 1; });
      return '<div class="card"><h3>' + title + '</h3><p class="muted small" style="margin-top:-4px">' + what + '</p><div class="scroll"><table class="prt"><tr><th>With effect from</th><th>Till</th><th class="r">' + (mt ? 'Rate (₹ per km)' : title + ' %') + '</th><th>Note</th><th>Added by</th>' + (S.admin ? '<th></th>' : '') + '</tr>' +
        l.map(function (r, i) {
          var nx = l[i + 1], till = nx ? fmt(addDays(nx.from_date, -1), false, true) : 'Ongoing', cur = r.from_date <= td && (!nx || nx.from_date > td);
          if (S.admin && ed === r.id) return '<tr><td colspan="6"><form class="row prf" data-rrf="' + r.id + '" data-k="' + kind + '" style="margin:0" novalidate><label class="fl">With effect from<input type="date" name="d" value="' + r.from_date + '"></label><label class="fl">' + U + '<input type="number" name="p" inputmode="decimal" min="0" step="0.01" value="' + Number(r.value) + '"></label><label class="fl">Note<input name="n" maxlength="200" value="' + esc(r.note || '') + '" placeholder="Optional"></label><button class="btn sm">Save</button><button type="button" class="linkbtn" data-rrx="1">Cancel</button></form><p class="err" id="rr-err-' + r.id + '"></p></td></tr>';
          return '<tr' + (cur ? ' class="cur"' : '') + '><td class="nw"><b>' + esc(fmt(r.from_date, true, true)) + '</b>' + (cur ? ' <span class="tag t-ok">Now</span>' : r.from_date > td ? ' <span class="tag t-info">Upcoming</span>' : '') + '</td><td class="nw" data-l="Till">' + esc(till) + '</td><td class="r"><b>' + show(r.value) + '</b></td><td data-l="Note">' + esc(r.note || '—') + '</td><td class="sub" data-l="Added by">' + esc((r.created_by || '').split('@')[0] || '—') + '</td>' +
            (S.admin ? '<td class="r nw"><button type="button" class="iconbtn" data-rre="' + r.id + '">Correct</button> <button type="button" class="iconbtn del" data-rrd="' + r.id + '">Remove</button></td>' : '') + '</tr>';
        }).join('') + '</table></div>' + (l.length ? '' : '<p class="empty">No ' + title + ' rate yet, so the Profit &amp; Loss counts it as zero.' + (S.admin ? ' Add the first one below.' : '') + '</p>') +
        (S.admin ? '<form class="row prf prn" data-rrf="0" data-k="' + kind + '" style="margin:12px 0 0" novalidate><b class="prl">New ' + (mt ? 'rate' : title + ' %') + '</b><label class="fl">' + U + '<input type="number" name="p" inputmode="decimal" min="0" step="0.01" placeholder="e.g. ' + eg + '"></label><label class="fl">With effect from<input type="date" name="d" value="' + (l.length ? td : '2026-12-01') + '"></label><label class="fl">Note<input name="n" maxlength="200" placeholder="Optional"></label><button class="btn g sm">Add</button></form><p class="err" id="rr-err-0' + kind + '"></p>' : '') + '</div>';
    };
    if (S.ratePage === 'maint') {
      var m0 = revOn('maint', td);
      main.innerHTML = '<div class="row"><h2>Vehicle Maintenance Rate</h2></div><p class="muted small" style="margin-top:-6px">Vehicle Maintenance in the Profit &amp; Loss = odometer km run by all coaches (ending reading − starting reading, from the Trip Register) × the rate per km in effect on each trip\'s travel date. It covers tyres, insurance, permits and road tax, cleaning, repairs and other upkeep. A new rate applies only from its date, so earlier months stay the same. ' + (S.admin ? 'Only admins can add, correct or remove a rate.' : 'View only. Only admins enter these.') + '</p>' +
        card('maint', 'Vehicle Maintenance', 'Rate in ₹ per km run.', 5) +
        '<div class="card"><h3>Example' + (m0 ? ' at today\'s rate' : '') + '</h3><table class="pl"><tr><td>One Guntur → Hyderabad trip</td><td class="r">280 km</td></tr><tr><td>Rate</td><td class="r">' + rate2(m0 ? m0.value : 5) + ' per km</td></tr><tr class="sum"><td>Vehicle Maintenance for that trip</td><td class="r">' + rate2(280 * (m0 ? Number(m0.value) : 5)) + '</td></tr></table></div>';
    } else
    main.innerHTML = '<div class="row"><h2>GST &amp; Commission</h2></div><p class="muted small" style="margin-top:-6px">The collection entered for each trip includes GST and the booking commission. The Profit &amp; Loss takes each out separately, as two different lines. Each has its own rates with "with effect from" dates; a new rate applies only from its date. ' + (S.admin ? 'Only admins can add, correct or remove a rate.' : 'View only. Only admins enter these.') + '</p>' +
      card('gst', 'GST', 'GST included in the collection (taken out of revenue).', 5) +
      card('commission', 'Booking commission', 'Average commission across all bookings (direct bookings have none), as a % of the fare excluding GST. Shown as a cost in the Profit &amp; Loss.', 10) +
      '<div class="card"><h3>Example' + (g0 || c0 ? ' at today\'s rates' : '') + '</h3><table class="pl"><tr><td>Collection entered for a trip</td><td class="r">' + rate2(1000) + '</td></tr><tr><td>Less GST (' + pct2(g) + ' included)</td><td class="r neg">− ' + rate2(1000 - fare) + '</td></tr><tr class="sum"><td>Revenue (fare excluding GST)</td><td class="r">' + rate2(fare) + '</td></tr><tr><td>Booking commission (' + pct2(c) + ' of fare), a cost</td><td class="r neg">− ' + rate2(cm) + '</td></tr><tr class="sum"><td>Left after commission</td><td class="r">' + rate2(fare - cm) + '</td></tr></table></div>';
    if (!S.admin) return;
    main.querySelectorAll('[data-rrf]').forEach(function (f) { f.addEventListener('submit', function (e) {
      e.preventDefault(); var id = +f.dataset.rrf, k = f.dataset.k, el = $('rr-err-' + (id || '0' + k)), p = numIn(f.p.value), d = f.d.value;
      el.textContent = f.p.value === '' || !(p >= 0 && (k === 'maint' ? p < 10000 : p <= 50)) ? (k === 'maint' ? 'Enter the rate in ₹ per km.' : 'Enter the % (0 to 50).') : !/^\d{4}-\d{2}-\d{2}$/.test(d) ? 'Choose the "with effect from" date.' : ''; if (el.textContent) return;
      var row = { kind: k, value: p, from_date: d, note: f.n.value.trim() || null };
      q(id ? sb.from('pl_rates').update(row).eq('id', id).select() : sb.from('pl_rates').insert(row).select()).then(function (x) { if (!x || !x.length) throw new Error('permission denied'); S.rrEdit = 0; return loadFin(); })
        .then(function () { toast((k === 'gst' ? 'GST ' + pct2(p) : k === 'maint' ? 'Vehicle Maintenance ' + rate2(p) + ' per km' : 'Commission ' + pct2(p)) + ' from ' + fmt(d, false, true)); route_(); })
        .catch(function (er) { el.textContent = /duplicate|unique|_uq/i.test(er.message || '') ? 'There is already a rate from that date. Use Correct on that line instead.' : friendly(er); });
    }); });
    main.querySelectorAll('[data-rre]').forEach(function (b) { b.onclick = function () { S.rrEdit = +b.dataset.rre; vRev(); }; });
    main.querySelectorAll('[data-rrx]').forEach(function (b) { b.onclick = function () { S.rrEdit = 0; vRev(); }; });
    main.querySelectorAll('[data-rrd]').forEach(function (b) { b.onclick = function () { sureBtn(b, 'Remove', function () {
      q(sb.from('pl_rates').delete().eq('id', +b.dataset.rrd).select()).then(function (x) { if (!x || !x.length) throw new Error('permission denied'); return loadFin(); }).then(function () { toast('Rate removed'); route_(); }).catch(function (e) { b.disabled = false; toast(friendly(e), true); });
    }); }; });
  }

  // Operations > Expenses: management expenses and other running costs (maintenance, tyres, insurance, permits...).
  function vExp() {
    if (finGate('Expenses')) return;
    var X = S.ex || (S.ex = { from: monthStart(today()), to: monthEnd(today()), kind: '' }), from = X.from, to = X.to, nd = nDays(from, to);
    return fresh(loadExp(to)).then(function (all) {
      var list = all.filter(function (e) { return expIn(e, from, to) > 0.004 && (!X.kind || (HD(e.head_id) || {}).kind === X.kind); }).reverse();
      var sumK = function (k) { return list.reduce(function (n, e) { return n + ((HD(e.head_id) || {}).kind === k || !k ? expIn(e, from, to) : 0); }, 0); };
      var byHead = {}; list.forEach(function (e) { byHead[e.head_id] = (byHead[e.head_id] || 0) + expIn(e, from, to); });
      var headOpts = function (sel) { return ['operating', 'management'].map(function (k) { return '<optgroup label="' + (k === 'operating' ? 'Operating (bus running)' : 'Management (office)') + '">' + headsOf(k).filter(function (h) { return h.active || h.id === sel; }).map(function (h) { return '<option value="' + h.id + '"' + (h.id === sel ? ' selected' : '') + '>' + esc(h.name) + '</option>'; }).join('') + '</optgroup>'; }).join('') + (S.admin ? '<option value="new">+ Add new head…</option>' : ''); };
      var coachOpts = function (sel) { return '<option value="">Whole fleet / office</option>' + S.coaches.map(function (c) { return '<option value="' + c.id + '"' + (c.id === sel ? ' selected' : '') + '>' + esc(c.reg_no) + '</option>'; }).join(''); };
      var spOpts = function (sel) { return [0, 1, 3, 6, 12].concat([0, 1, 3, 6, 12].indexOf(Number(sel)) < 0 ? [Number(sel)] : []).map(function (n) { return '<option value="' + n + '"' + (n === Number(sel || 0) ? ' selected' : '') + '>' + (n ? 'Spread over ' + spreadLabel(n) : 'Only this date') + '</option>'; }).join(''); };
      var form = function (e) {
        e = e || {}; var id = e.id ? 'ex-ef' : 'ex-nf';
        return '<form class="exf" id="' + id + '" novalidate><div class="exg">' +
          '<label class="fl">Repeats<select name="r"><option value="0">One time</option><option value="1"' + (e.repeat_monthly ? ' selected' : '') + '>Every month</option></select></label>' +
          '<label class="fl"><span class="exdl">Date</span><input type="date" name="d" value="' + (e.on_date || today()) + '"></label>' +
          '<label class="fl exrp" hidden>Till (optional)<input type="date" name="u" value="' + (e.until_date || '') + '"></label>' +
          '<label class="fl">Expense head<select name="h">' + headOpts(e.head_id) + '</select></label>' +
          '<label class="fl exnh" hidden>New head name<input name="hn" maxlength="60" placeholder="e.g. Battery service"></label>' +
          '<label class="fl exnh" hidden>Type<select name="hk"><option value="operating">Operating (bus running)</option><option value="management">Management (office)</option></select></label>' +
          '<label class="fl">Coach<select name="c">' + coachOpts(e.coach_id) + '</select></label>' +
          '<label class="fl"><span class="exal">Amount paid (₹)</span><input type="number" name="a" inputmode="decimal" min="0" step="0.01" value="' + (e.amount != null ? Number(e.amount) : '') + '" placeholder="Including GST paid"></label>' +
          '<label class="fl">Count it<select name="s">' + spOpts(e.spread_months) + '</select></label>' +
          '<label class="fl">Bill / receipt no.<input name="b" maxlength="60" value="' + esc(e.bill_no || '') + '" placeholder="Optional"></label>' +
          '<label class="fl exw">Description<input name="n" maxlength="300" value="' + esc(e.description || '') + '" placeholder="e.g. Front tyres replaced, 2 nos."></label>' +
          '</div><div class="row" style="margin:10px 0 0"><button class="btn ' + (e.id ? '' : 'g ') + 'sm">' + (e.id ? 'Save' : 'Add expense') + '</button>' + (e.id ? '<button type="button" class="linkbtn" id="ex-x">Cancel</button>' : '') + '<span class="sub exhint"></span></div><p class="err" id="' + id + '-err"></p></form>';
      };
      var row = function (e) {
        var h = HD(e.head_id) || {}, inR = expIn(e, from, to), sp = Number(e.spread_months);
        if (S.admin && X.edit === e.id) return '<tr><td colspan="8">' + form(e) + '</td></tr>';
        var rp = e.repeat_monthly, st = rp && expStop(e);
        return '<tr><td class="nw">' + (rp ? '<span class="sub">From</span> ' : '') + '<b>' + esc(fmt(e.on_date, true, true)) + '</b>' + (rp ? '<div class="sub">Every month' + (Number(e.spread_months) ? ', spread over the month' : ', on day ' + (+e.on_date.slice(8))) + '<br>' + (st ? 'till ' + esc(fmt(st, false, true)) : 'ongoing') + '</div>' : '') + '</td><td class="wr"><b>' + esc(h.name || '?') + '</b><div class="sub">' + (h.kind === 'management' ? 'Management' : 'Operating') + '</div></td><td class="nw">' + esc(e.coach_id ? (C(e.coach_id) || {}).reg_no || '?' : 'Whole fleet') + '</td>' +
          '<td class="wr">' + esc(e.description || '—') + (e.bill_no ? '<div class="sub">Bill ' + esc(e.bill_no) + '</div>' : '') + '</td><td class="r nw">' + rate2(e.amount) + (rp ? '<div class="sub">a month</div>' : sp ? '<div class="sub">spread ' + spreadLabel(sp) + '<br>till ' + esc(fmt(expEnd(e), false, true)) + '</div>' : '') + '</td>' +
          '<td class="r nw"><b>' + rup(inR) + '</b></td><td class="sub">' + esc(sgWho(null, e.updated_by || e.created_by)) + '</td>' +
          '<td class="r nw">' + (S.admin ? '<button type="button" class="iconbtn" data-exe="' + e.id + '">Correct</button> <button type="button" class="iconbtn del" data-exd="' + e.id + '">Remove</button>' : '') + '</td></tr>';
      };
      var tops = Object.keys(byHead).map(function (k) { return [HD(+k) || { name: '?' }, byHead[k]]; }).sort(function (a, b) { return b[1] - a[1]; });
      main.innerHTML = '<div class="row"><h2>Expenses</h2><span class="sp"></span>' + rangeBar('ex', from, to) + '</div>' +
        '<div class="row"><select id="ex-kind" aria-label="Type"><option value="">All expenses</option><option value="operating"' + (X.kind === 'operating' ? ' selected' : '') + '>Operating only</option><option value="management"' + (X.kind === 'management' ? ' selected' : '') + '>Management only</option></select></div>' +
        '<p class="muted small" style="margin-top:-6px"><b>' + esc(rangeLabel(from, to)) + '</b> (' + nd + ' day' + (nd > 1 ? 's' : '') + '). Bills and payments that are not already in the portal. Energy, pilot pay, tolls and amenities come from their own pages, so don\'t enter them here. EMIs go in <a href="#loans">Loans &amp; EMI</a>. ' + (S.admin ? '' : 'View only.') + '</p>' +
        '<div class="grid k4">' + kpi(rup(sumK('')), 'Total in these dates') + kpi(rup(sumK('operating')), 'Operating') + kpi(rup(sumK('management')), 'Management') + kpi(list.length, 'Bills counted') + '</div>' +
        (S.admin ? '<div class="card"><h3>Add an expense</h3>' + form() + '</div>' : '') +
        '<div class="card scroll"><h3>Expenses counted in these dates</h3>' + (list.length ? '<table><tr><th>Date</th><th>Head</th><th>Coach</th><th>Description</th><th class="r">Amount paid</th><th class="r">In these dates</th><th>By</th><th></th></tr>' + list.map(row).join('') +
          '<tr class="total"><td>Total</td><td></td><td></td><td></td><td></td><td class="r">' + rup(sumK('')) + '</td><td></td><td></td></tr></table>' : '<p class="empty">No expenses in these dates.</p>') + '</div>' +
        (tops.length ? '<div class="card scroll"><h3>By head</h3><table><tr><th>Head</th><th>Type</th><th class="r">Amount</th></tr>' + tops.map(function (x) { return '<tr><td>' + esc(x[0].name) + '</td><td class="sub">' + (x[0].kind === 'management' ? 'Management' : 'Operating') + '</td><td class="r"><b>' + rup(x[1]) + '</b></td></tr>'; }).join('') + '</table></div>' : '') +
        (S.admin ? '<div class="card"><h3>Expense heads</h3><p class="muted small" style="margin-top:-4px">Switch off a head you no longer use; old expenses keep it.</p><div class="hdl">' + ['operating', 'management'].map(function (k) { return '<div><b class="sub">' + (k === 'operating' ? 'Operating' : 'Management') + '</b>' + headsOf(k).map(function (h) { return '<div class="hdr' + (h.active ? '' : ' off') + '"><span>' + esc(h.name) + '</span><button type="button" class="linkbtn" data-hdt="' + h.id + '">' + (h.active ? 'Switch off' : 'Switch on') + '</button></div>'; }).join('') + '</div>'; }).join('') + '</div></div>' : '');
      bindRange('ex', function (f, t) { X.from = f; X.to = t; X.edit = 0; });
      $('ex-kind').onchange = function () { X.kind = this.value; route_(); };
      if (!S.admin) return;
      var exMode = function (f) {
        var m = f.r.value === '1', sv = Number(f.s.value);
        f.querySelector('.exdl').textContent = m ? 'With effect from' : 'Date';
        f.querySelector('.exal').textContent = m ? 'Amount per month (₹)' : 'Amount paid (₹)';
        f.querySelectorAll('.exrp').forEach(function (x) { x.hidden = !m; });
        f.s.innerHTML = m ? '<option value="0">On this day each month</option><option value="1">Spread over each month</option>' : spOpts(sv);
        f.s.value = String(m ? Math.min(1, sv) : sv); if (f.s.selectedIndex < 0) f.s.selectedIndex = 0;
        f.querySelector('.exhint').textContent = m ? 'Counts every month from this date until Till, or until you add a newer monthly amount for the same head and coach (that one takes over from its date).' : 'Spread a yearly or quarterly payment (insurance, road tax) so each month carries its share.';
      };
      main.querySelectorAll('.exf').forEach(function (f) { exMode(f); f.r.onchange = function () { exMode(f); }; });
      main.querySelectorAll('.exf select[name=h]').forEach(function (s) { s.onchange = function () { var nw = s.value === 'new'; s.form.querySelectorAll('.exnh').forEach(function (x) { x.hidden = !nw; }); if (nw) s.form.hn.focus(); }; });
      var save = function (f, id) {
        var err = $(f.id + '-err'), a = numIn(f.a.value), d = f.d.value;
        var rpt = f.r.value === '1', u = rpt ? f.u.value : '';
        err.textContent = !/^\d{4}-\d{2}-\d{2}$/.test(d) ? 'Choose the date.' : u && u < d ? 'Till must be on or after the with effect from date.' : f.a.value === '' || !(a > 0) ? 'Enter the amount paid in ₹.' : f.h.value === 'new' && !f.hn.value.trim() ? 'Type the new head name.' : '';
        if (err.textContent) return;
        var btn = f.querySelector('button'); btn.disabled = true;
        var head = f.h.value === 'new' ? q(sb.from('expense_heads').insert({ name: f.hn.value.trim(), kind: f.hk.value, sort: 100 }).select()).then(function (x) { return loadFin().then(function () { return x[0].id; }); }) : Promise.resolve(+f.h.value);
        head.then(function (hid) {
          var r = { on_date: d, head_id: hid, coach_id: f.c.value ? +f.c.value : null, amount: a, spread_months: rpt ? Math.min(1, +f.s.value) : +f.s.value, bill_no: f.b.value.trim() || null, description: f.n.value.trim() || null };
          if (rpt || (id && ((all.filter(function (x) { return x.id === id; })[0] || {}).repeat_monthly))) { r.repeat_monthly = rpt; r.until_date = u || null; }
          return q(id ? sb.from('fleet_expenses').update(r).eq('id', id).select() : sb.from('fleet_expenses').insert(r).select());
        }).then(function (x) { if (!x || !x.length) throw new Error('permission denied'); toast((id ? 'Expense corrected · ' : 'Expense added · ') + rate2(a)); X.edit = 0; S.dirty = false; route_(); })
          .catch(function (e) { btn.disabled = false; err.textContent = /expense_heads_name_uq|duplicate/i.test(e.message || '') ? 'A head with that name already exists. Pick it from the list.' : friendly(e); });
      };
      $('ex-nf').addEventListener('submit', function (e) { e.preventDefault(); save(this, 0); });
      if ($('ex-ef')) $('ex-ef').addEventListener('submit', function (e) { e.preventDefault(); save(this, X.edit); });
      if ($('ex-x')) $('ex-x').onclick = function () { X.edit = 0; vExp(); };
      main.querySelectorAll('[data-exe]').forEach(function (b) { b.onclick = function () { X.edit = +b.dataset.exe; vExp(); }; });
      main.querySelectorAll('[data-exd]').forEach(function (b) { b.onclick = function () { sureBtn(b, 'Remove', function () {
        q(sb.from('fleet_expenses').delete().eq('id', +b.dataset.exd).select()).then(function (x) { if (!x || !x.length) throw new Error('permission denied'); toast('Expense removed'); route_(); }).catch(function (e) { b.disabled = false; toast(friendly(e), true); });
      }); }; });
      main.querySelectorAll('[data-hdt]').forEach(function (b) { b.onclick = function () { var h = HD(+b.dataset.hdt); b.disabled = true;
        q(sb.from('expense_heads').update({ active: !h.active }).eq('id', h.id).select()).then(loadFin).then(function () { toast(h.name + (h.active ? ' switched off' : ' switched on')); vExp(); }).catch(function (e) { b.disabled = false; toast(friendly(e), true); });
      }; });
    });
  }

  // Operations > Loans & EMI: each loan = amount, interest % a year, tenure in months and loan start date.
  // EMI and the month-by-month split into interest and principal are worked out from these (reducing balance):
  //   EMI = P x r x (1+r)^n / ((1+r)^n - 1), r = rate / 12 / 100; each month interest = balance x r, principal = EMI - interest.
  // The first EMI is one month after the start date; the last EMI (end date) is "tenure" months after the start date.
  // (coach_loans.first_emi stores the first EMI date; loans are for the company, not per coach.)
  function emiOf(P, rate, n) { var r = rate / 1200; return !n ? 0 : !r ? P / n : P * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1); }
  function loanSchedule(l) {
    var P = Number(l.amount), n = Number(l.months), rate = Number(l.rate_pct || 0), r = rate / 1200, emi = Math.round(emiOf(P, rate, n) * 100) / 100, bal = P, out = [];
    for (var k = 0; k < n; k++) {
      var i = Math.round(bal * r * 100) / 100, p = k === n - 1 ? Math.round(bal * 100) / 100 : Math.round((emi - i) * 100) / 100;
      bal = Math.round((bal - p) * 100) / 100; var d = plusMonths(l.first_emi, k);
      out.push({ loan_id: l.id, due_date: d, interest: i, principal: p, paid_on: d <= today() ? d : null, note: null });
    }
    return out;
  }
  function loanStart(l) { return plusMonths(l.first_emi, -1); }
  function loanEnd(l) { return l.months ? plusMonths(l.first_emi, Number(l.months) - 1) : null; }
  function loanName(l) { var ld = l.lender && l.lender !== '—' ? l.lender : ''; return ld && l.loan_no ? ld + ' · ' + l.loan_no : ld || l.loan_no || 'Loan ' + l.id; }
  function vLoans(sel) {
    if (finGate('Loans &amp; EMI')) return;
    var lid = sel && sel !== 'new' ? +sel : 0, loan = lid ? (S.loans || []).filter(function (l) { return l.id === lid; })[0] : null;
    return fresh(qAll(function () { return sb.from('loan_emis').select('*').order('due_date').order('id'); })).then(function (emis) {
      var of = function (l) { return emis.filter(function (m) { return m.loan_id === l.id; }); };
      // Repaid / paid so far = EMIs due up to today.
      var stat = function (l) { var td = today(), m = of(l), due = m.filter(function (x) { return x.due_date <= td; }), p = due.reduce(function (n, x) { return n + Number(x.principal); }, 0), i = due.reduce(function (n, x) { return n + Number(x.interest); }, 0), ti = m.reduce(function (n, x) { return n + Number(x.interest); }, 0); return { n: m.length, nd: due.length, p: p, i: i, ti: ti, bal: Number(l.amount) - p }; };
      var loanForm = function (l) {
        l = l || {};
        return '<form class="exf" id="ln-f" novalidate><div class="exg">' +
          '<label class="fl">Loan amount (₹)<input type="number" name="a" inputmode="decimal" min="0" step="0.01" value="' + (l.amount != null ? Number(l.amount) : '') + '" placeholder="e.g. 12000000"></label>' +
          '<label class="fl">Interest (% a year)<input type="number" name="r" inputmode="decimal" min="0" max="60" step="0.001" value="' + (l.rate_pct != null ? Number(l.rate_pct) : '') + '" placeholder="e.g. 9.5"></label>' +
          '<label class="fl">Tenure (months)<input type="number" name="m" inputmode="numeric" min="1" max="360" value="' + (l.months || '') + '" placeholder="e.g. 60"></label>' +
          '<label class="fl">Loan start date<input type="date" name="d" value="' + (l.first_emi ? loanStart(l) : '') + '"></label>' +
          '<label class="fl">Loan name / lender<input name="ld" maxlength="80" value="' + esc(l.lender && l.lender !== '—' ? l.lender : '') + '" placeholder="Optional, e.g. SBI"></label>' +
          '<label class="fl">Loan account no.<input name="no" maxlength="60" value="' + esc(l.loan_no || '') + '" placeholder="Optional"></label>' +
          '</div><div class="lncalc" id="ln-calc"></div><div class="row" style="margin:10px 0 0"><button class="btn ' + (l.id ? '' : 'g ') + 'sm">' + (l.id ? 'Save loan' : 'Add loan') + '</button><a class="linkbtn" href="#loans' + (l.id ? '/' + l.id : '') + '">Cancel</a></div><p class="err" id="ln-err"></p></form>';
      };
      if (!loan) {
        var act = (S.loans || []).filter(function (l) { return l.active; }), tot = act.reduce(function (o, l) { var s = stat(l); o.bal += s.bal; o.emi += Number(l.emi || 0); o.p += s.p; o.i += s.i; return o; }, { bal: 0, emi: 0, p: 0, i: 0 });
        var nowM = monthStart(today()), thisM = emis.filter(function (m) { return monthStart(m.due_date) === nowM; });
        main.innerHTML = '<div class="row"><h2>Loans &amp; EMI</h2>' + (S.admin && sel !== 'new' ? '<span class="sp"></span><a class="btn g" href="#loans/new">+ Add new loan</a>' : '') + '</div>' +
          '<p class="muted small" style="margin-top:-6px">Enter each loan\'s amount, interest % a year, tenure in months and start date. The EMI, end date and each month\'s split into <b>interest</b> and <b>principal</b> are worked out for you. Interest is an expense in the Profit &amp; Loss; principal is repayment of the loan, shown separately under cash flow. ' + (S.admin ? '' : 'View only.') + '</p>' +
          '<div class="grid k4">' + kpi(rup(tot.bal), 'Loan outstanding') + kpi(rup(tot.emi), 'EMIs a month') + kpi(rup(thisM.reduce(function (n, m) { return n + Number(m.interest); }, 0)), 'Interest · ' + MONL[parse(nowM).getUTCMonth()]) + kpi(rup(thisM.reduce(function (n, m) { return n + Number(m.principal); }, 0)), 'Principal · ' + MONL[parse(nowM).getUTCMonth()]) + '</div>' +
          (S.admin && sel === 'new' ? '<div class="card"><h3>New loan</h3>' + loanForm() + '</div>' : '') +
          '<div class="card scroll"><h3>Loans</h3>' + ((S.loans || []).length ? '<table><tr><th>Loan</th><th class="r">Loan amount</th><th class="r">Interest</th><th class="r">Tenure</th><th>Start date</th><th>End date</th><th class="r">EMI</th><th class="r">EMIs paid</th><th class="r">Outstanding</th><th></th></tr>' +
            S.loans.map(function (l) { var s = stat(l); return '<tr' + (l.active ? '' : ' class="off"') + '><td><b>' + esc(loanName(l)) + '</b>' + (l.active ? '' : ' <span class="tag">Closed</span>') + '</td><td class="r">' + rup(l.amount) + '</td><td class="r">' + (l.rate_pct != null ? pct2(l.rate_pct) : '—') + '</td><td class="r">' + (l.months ? l.months + ' months' : '—') + '</td><td class="nw">' + esc(fmt(loanStart(l), false, true)) + '</td><td class="nw">' + (loanEnd(l) ? esc(fmt(loanEnd(l), false, true)) : '—') + '</td><td class="r">' + rate2(l.emi) + '</td><td class="r">' + s.nd + (l.months ? ' of ' + l.months : '') + '</td><td class="r"><b>' + rup(s.bal) + '</b></td><td class="r"><a class="btn sm ghost" href="#loans/' + l.id + '">Open EMIs</a></td></tr>'; }).join('') +
            '<tr class="total"><td>Total</td><td class="r">' + rup(S.loans.reduce(function (n, l) { return n + Number(l.amount); }, 0)) + '</td><td></td><td></td><td></td><td></td><td class="r">' + rup(tot.emi) + '</td><td></td><td class="r">' + rup(tot.bal) + '</td><td></td></tr></table>'
            : '<p class="empty">No loans yet.' + (S.admin ? ' Tap + Add new loan.' : '') + '</p>') + '</div>';
        if ($('ln-f')) bindLoanForm(null);
        return;
      }
      // ----- one loan: EMI schedule -----
      var m = of(loan), s = stat(loan), ed = S.emEdit || 0, bal = Number(loan.amount), td = today();
      var rows = m.map(function (x) {
        bal -= Number(x.principal); var b = bal;
        if (S.admin && ed === x.id) return '<tr><td colspan="8"><form class="row prf" id="em-ef" style="margin:0" novalidate><label class="fl">Due date<input type="date" name="d" value="' + x.due_date + '"></label><label class="fl">Interest ₹<input type="number" name="i" inputmode="decimal" min="0" step="0.01" value="' + Number(x.interest) + '"></label><label class="fl">Principal ₹<input type="number" name="p" inputmode="decimal" min="0" step="0.01" value="' + Number(x.principal) + '"></label><label class="fl">Paid on<input type="date" name="pd" value="' + (x.paid_on || '') + '"></label><label class="fl">Note<input name="n" maxlength="200" value="' + esc(x.note || '') + '"></label><button class="btn sm">Save</button><button type="button" class="linkbtn" id="em-x">Cancel</button></form><p class="err" id="em-ef-err"></p></td></tr>';
        return '<tr' + (x.due_date > td ? ' class="fut"' : '') + '><td class="r sub">' + (m.indexOf(x) + 1) + '</td><td class="nw"><b>' + esc(fmt(x.due_date, true, true)) + '</b></td><td class="r">' + rate2(Number(x.interest) + Number(x.principal)) + '</td><td class="r">' + rate2(x.interest) + '</td><td class="r">' + rate2(x.principal) + '</td><td class="r"><b>' + rup(b) + '</b></td><td class="nw">' + (x.paid_on ? esc(fmt(x.paid_on, false, true)) : x.due_date < td ? '<span class="tag t-warn">Not marked paid</span>' : '<span class="sub">Upcoming</span>') + (x.note ? '<div class="sub">' + esc(x.note) + '</div>' : '') + '</td>' +
          '<td class="r nw">' + (S.admin ? '<button type="button" class="iconbtn" data-eme="' + x.id + '">Correct</button>' : '') + '</td></tr>';
      }).join('');
      main.innerHTML = '<div class="row"><a class="linkbtn" href="#loans">‹ All loans</a></div><div class="row"><h2>' + esc(loanName(loan)) + '</h2>' + (S.admin ? '<span class="sp"></span><button type="button" class="btn ghost sm" id="ln-ed">Edit loan</button>' : '') + '</div>' +
        '<p class="muted small" style="margin-top:-6px">' + rup(loan.amount) + (loan.rate_pct != null ? ' at ' + pct2(loan.rate_pct) + ' a year' : '') + (loan.months ? ' for ' + loan.months + ' months' : '') + ' · started ' + esc(fmt(loanStart(loan), false, true)) + (loanEnd(loan) ? ' · last EMI ' + esc(fmt(loanEnd(loan), false, true)) : '') + (loan.emi ? ' · EMI ' + rate2(loan.emi) : '') + '</p>' +
        '<div id="ln-edbox"></div>' +
        '<div class="grid k4">' + kpi(rup(s.bal), 'Outstanding today') + kpi(rup(s.p), 'Principal repaid so far') + kpi(rup(s.i), 'Interest paid so far') + kpi(s.nd + (loan.months ? ' of ' + loan.months : ''), 'EMIs paid', loan.months ? (loan.months - s.nd) + ' to go' : '') + '</div>' +
        '<div class="card scroll"><h3>EMI schedule</h3><p class="muted small" style="margin-top:-4px">Worked out from the loan terms. ' + (S.admin ? 'If the lender\'s statement differs, use Correct on that month.' : '') + ' Total interest over the loan: <b>' + rup(s.ti) + '</b>.</p>' + (m.length ? '<table><tr><th class="r">#</th><th>Due date</th><th class="r">EMI</th><th class="r">Interest<div class="thn">expense</div></th><th class="r">Principal<div class="thn">loan repayment</div></th><th class="r">Outstanding after</th><th>Paid on</th><th></th></tr>' + rows + '</table>' : '<p class="empty">No EMI schedule yet.' + (S.admin ? ' Open Edit loan and save to build it.' : '') + '</p>') + '</div>';
      if (!S.admin) return;
      $('ln-ed').onclick = function () { $('ln-edbox').innerHTML = '<div class="card"><h3>Edit loan</h3>' + loanForm(loan) + '<p class="sub" style="margin:8px 0 0">Saving rebuilds the EMI schedule from the new terms (corrections made to single months are replaced).</p><p style="margin:10px 0 0"><button type="button" class="linkbtn" id="ln-close">' + (loan.active ? 'Mark loan closed' : 'Reopen loan') + '</button></p></div>'; this.hidden = true; bindLoanForm(loan);
        $('ln-close').onclick = function () { q(sb.from('coach_loans').update({ active: !loan.active }).eq('id', loan.id).select()).then(loadFin).then(function () { toast(loan.active ? 'Loan marked closed' : 'Loan reopened'); route_(); }).catch(function (e) { toast(friendly(e), true); }); }; };
      if ($('em-ef')) $('em-ef').addEventListener('submit', function (e) { e.preventDefault(); var f = this, i = numIn(f.i.value), p = numIn(f.p.value), d = f.d.value; $('em-ef-err').textContent = !/^\d{4}-\d{2}-\d{2}$/.test(d) ? 'Choose the due date.' : f.i.value === '' || !(i >= 0) ? 'Enter the interest in ₹.' : f.p.value === '' || !(p >= 0) ? 'Enter the principal in ₹.' : ''; if ($('em-ef-err').textContent) return;
        q(sb.from('loan_emis').update({ due_date: d, interest: i, principal: p, paid_on: f.pd.value || null, note: f.n.value.trim() || 'Corrected to lender statement' }).eq('id', ed).select()).then(function (r) { if (!r || !r.length) throw new Error('permission denied'); S.emEdit = 0; toast('EMI corrected'); route_(); }).catch(function (er) { $('em-ef-err').textContent = /duplicate|_uq|unique/i.test(er.message || '') ? 'There is already an EMI on that date.' : friendly(er); }); });
      if ($('em-x')) $('em-x').onclick = function () { S.emEdit = 0; route_(); };
      main.querySelectorAll('[data-eme]').forEach(function (b) { b.onclick = function () { S.emEdit = +b.dataset.eme; route_(); }; });
    });
    function bindLoanForm(l) {
      var f = $('ln-f');
      var calc = function () {
        var a = numIn(f.a.value), r = numIn(f.r.value), n = +f.m.value, d = f.d.value;
        $('ln-calc').innerHTML = a > 0 && f.r.value !== '' && r >= 0 && n > 0 ? '<span>EMI <b>' + rate2(Math.round(emiOf(a, r, n) * 100) / 100) + '</b> a month</span>' + (d ? '<span>First EMI <b>' + esc(fmt(plusMonths(d, 1), false, true)) + '</b></span><span>End date (last EMI) <b>' + esc(fmt(plusMonths(d, n), false, true)) + '</b></span>' : '') + '<span>Total interest <b>' + rup(emiOf(a, r, n) * n - a) + '</b></span>' : '<span class="sub">Enter amount, interest and tenure to see the EMI and end date.</span>';
      };
      ['a', 'r', 'm', 'd'].forEach(function (k) { f[k].addEventListener('input', calc); }); calc();
      f.addEventListener('submit', function (e) {
        e.preventDefault(); var a = numIn(f.a.value), r = numIn(f.r.value), n = +f.m.value, d = f.d.value, err = $('ln-err'), btn = f.querySelector('button');
        err.textContent = f.a.value === '' || !(a > 0) ? 'Enter the loan amount in ₹.' : f.r.value === '' || !(r >= 0 && r < 60) ? 'Enter the interest % a year.' : !(n >= 1 && n <= 360) ? 'Enter the tenure in months.' : !/^\d{4}-\d{2}-\d{2}$/.test(d) ? 'Choose the loan start date.' : '';
        if (err.textContent) return;
        var row = { coach_id: null, lender: f.ld.value.trim() || '—', loan_no: f.no.value.trim() || null, amount: a, rate_pct: r, months: n, emi: Math.round(emiOf(a, r, n) * 100) / 100, first_emi: plusMonths(d, 1) };
        btn.disabled = true;
        q(l ? sb.from('coach_loans').update(row).eq('id', l.id).select() : sb.from('coach_loans').insert(row).select()).then(function (x) {
          if (!x || !x.length) throw new Error('permission denied'); var nl = x[0];
          // Build (or rebuild) the EMI schedule from the loan terms.
          return (l ? q(sb.from('loan_emis').delete().eq('loan_id', nl.id).select()) : Promise.resolve()).then(function () { return q(sb.from('loan_emis').insert(loanSchedule(nl)).select()); }).then(function () { return loadFin(); }).then(function () { return nl; });
        }).then(function (nl) { toast(l ? 'Loan saved, EMI schedule rebuilt' : 'Loan added with ' + n + ' EMIs'); S.dirty = false; if (l) route_(); else location.hash = '#loans/' + nl.id; })
          .catch(function (e2) { btn.disabled = false; err.textContent = friendly(e2); });
      });
    }
  }

  // Reports > Profit & Loss (before depreciation and tax), for any dates, all coaches or chosen coaches.
  // Shared costs (tolls are already per trip; whole-fleet expenses, whole-fleet loans, bonuses/deductions) are split
  // among coaches by their share of trips in the period when coaches are chosen or shown one by one.
  function vPL() {
    if (finGate('Profit &amp; Loss')) return;
    var O = S.pl || (S.pl = { from: monthStart(addMonths(today(), -1)), to: monthEnd(addMonths(today(), -1)) }), from = O.from, to = O.to;
    // Dates still to come are left out (so far = up to today), so spread expenses and EMIs of future days are not counted yet.
    var soFar = to > today() && from <= today(); if (soFar) to = today();
    var nd = nDays(from, to);
    return fresh(Promise.all([loadTrips(from, to), loadTolls(from, to), loadAdj(from, to), loadExp(to), loadEmis()])).then(function (r) {
      var all = r[0].filter(function (t) { return t.status === 'completed'; });
      return fresh(loadCharges(all)).then(function (ch) { return [all, r[1], r[2], r[3], r[4], ch]; });
    }).then(function (r) {
      var all = r[0], tolls = r[1], adj = r[2], exps = r[3].filter(function (e) { return expIn(e, from, to) > 0.004; }), emis = r[4], ch = r[5];
      var TS = tollShare(all, tolls); // P&L: pilot pay = weekly-amount cost + monthly-amount cost of every trip (user, 2026-12-05)
      var cf = false, trips = sortTrips(all.slice()); // entire fleet only
      var loanOf = {}; (S.loans || []).forEach(function (l) { loanOf[l.id] = l; });
      var oh = headsOf('operating'), mh = headsOf('management');
      // ----- one P&L for a set of trips + a share of fleet-wide costs over [f, t] -----
      // share(f, t) = this group's share of whole-fleet costs in those dates (1 = all; trips in group ÷ all trips otherwise).
      function build(tl, f, t, coachIds, share) {
        var o = { maint: 0, noKm: 0, trips: tl.length, gross: 0, gst: 0, comm: 0, net: 0, nCol: 0, noG: 0, noC: 0, energy: 0, noPrice: 0, kwh: 0, pilot: 0, pw: 0, pm: 0, padj: 0, nw: {}, nm: {}, toll: 0, amen: 0, noPax: 0, head: {}, km: 0, nKm: 0, interest: 0, principal: 0, intBy: {}, prinBy: {} };
        tl.forEach(function (x) {
          var n = netRev(x); if (n) { o.gross += n.gross; o.gst += n.gst; o.comm += n.comm; o.net += n.fare; o.nCol++; if (n.noG) o.noG++; if (n.noC) o.noC++; }
          (ch[x.id] || []).forEach(function (c) { var cc = chCost(c, x); o.kwh += Number(c.units) || 0; if (cc == null) o.noPrice++; else o.energy += cc; });
          [x.pilot1_id, x.pilot2_id].forEach(function (id) { var p = id && P(id); if (!p) return; o.pw += rateFor(p, 'weekly'); o.pm += rateFor(p, 'monthly'); o.nw[id] = 1; });
          o.toll += TS[x.id] || 0; var a = amenCost(x); if (a == null) o.noPax++; else o.amen += a;
          var k = odoKm(x); if (k != null) { o.km += k; o.nKm++; var mr = revOn('maint', x.travel_date); if (mr) o.maint += k * Number(mr.value); } else o.noKm++;
        });
        var inG = function (cid) { return cid ? (!coachIds || coachIds.indexOf(String(cid)) >= 0) ? 1 : 0 : share; };
        // Bonuses and deductions: counted once, on their own line.
        adj.forEach(function (a) { if (a.on_date < f || a.on_date > t) return; o.padj += Number(a.amount) * share; });
        o.pilot = o.pw + o.pm + o.padj;
        exps.forEach(function (e) { var w = inG(e.coach_id); if (w) o.head[e.head_id] = (o.head[e.head_id] || 0) + expIn(e, f, t) * w; });
        emis.forEach(function (m) { var l = loanOf[m.loan_id]; if (!l) return; var w = inG(l.coach_id); if (!w) return; var i = emiInt(m, f, t) * w, p = emiPrin(m, f, t) * w;
          o.interest += i; o.principal += p; o.intBy[l.id] = (o.intBy[l.id] || 0) + i; o.prinBy[l.id] = (o.prinBy[l.id] || 0) + p; });
        var sumH = function (l) { return l.reduce(function (n, h) { return n + (o.head[h.id] || 0); }, 0); };
        o.opx = o.comm + o.energy + o.pilot + o.toll + o.amen + o.maint + sumH(oh); o.contrib = o.net - o.opx; o.mgmt = sumH(mh);
        o.ebitda = o.contrib - o.mgmt; o.pbdt = o.ebitda - o.interest; o.cash = o.pbdt - o.principal;
        return o;
      }
      var tripShare = function (tl, f, t) { var n = all.filter(function (x) { return x.travel_date >= f && x.travel_date <= t; }).length; return n ? tl.filter(function (x) { return x.travel_date >= f && x.travel_date <= t; }).length / n : 0; };
      var tot = build(trips, from, to, cf ? O.coach : null, cf ? tripShare(trips, from, to) : 1);
      // periods
      var by = nd <= 31 ? 'day' : nd <= 124 ? 'week' : 'month', pk = function (d) { return by === 'week' ? weekStart(d) : by === 'month' ? monthStart(d) : d; };
      var pl = by === 'week' ? function (k) { var a = k < from ? from : k, e = addDays(k, 6); e = e > to ? to : e; return a === e ? fmt(a, true) : fmt(a) + ' – ' + fmt(e); } : by === 'month' ? function (k) { return monthName(k); } : function (k) { return fmt(k, true); };
      var keys = []; for (var d = from; d <= to; d = addDays(d, 1)) { var kk = pk(d); if (keys.indexOf(kk) < 0) keys.push(kk); }
      var periods = keys.map(function (k) { var a = k < from ? from : k, e = by === 'week' ? addDays(k, 6) : by === 'month' ? monthEnd(k) : k; e = e > to ? to : e; var tl = trips.filter(function (x) { return x.travel_date >= a && x.travel_date <= e; }); var o = build(tl, a, e, cf ? O.coach : null, cf ? tripShare(tl, a, e) : 1); o.label = pl(k); o.key = k; return o; });
      if (by === 'day') periods = periods.filter(function (o) { return o.trips || o.opx || o.mgmt || o.interest; });
      // ----- statement -----
      var nr = tot.net, pc = function (v) { return nr > 0 ? (v < 0 ? '−' : '') + Math.abs(Math.round(v / nr * 1000) / 10) + '%' : '—'; }, pt = function (v) { return tot.trips ? rupS(v / tot.trips) : '—'; };
      // Per km uses the same odometer km as Vehicle Maintenance: actual km run (trips with both readings).
      var pk2 = function (v) { return tot.km ? (v < 0 ? '− ' : '') + rate2(Math.abs(v) / tot.km) : '—'; };
      var neg = function (v) { return v < 0 ? ' neg' : ''; };
      var L = function (label, v, cls, sub, minus) { return '<tr class="' + (cls || '') + '"><td>' + label + (sub ? '<div class="sub">' + sub + '</div>' : '') + '</td><td class="r' + neg(v) + '">' + (minus && v ? '− ' + rup(v) : rupS(v)) + '</td><td class="r sub">' + pc(v) + '</td><td class="r sub">' + pt(v) + '</td><td class="r sub">' + pk2(v) + '</td></tr>'; };
      // One line per loan (interest, and principal under cash flow), then the total.
      var loanList = (S.loans || []).filter(function (l) { return tot.intBy[l.id] || tot.prinBy[l.id] || (l.active && loanStart(l) <= to && (!loanEnd(l) || loanEnd(l) >= from)); });
      var loanLines = function (k, w) { return loanList.length > 1 ? loanList.map(function (l) { return L(w + ' · ' + esc(loanName(l)), tot[k][l.id] || 0, 'ind', esc(rup(l.amount) + ' at ' + pct2(l.rate_pct || 0) + ', started ' + fmt(loanStart(l), false, true)), true); }).join('') : ''; };
      var Hd = function (t) { return '<tr class="hd"><td colspan="5">' + t + '</td></tr>'; };
      var hRows = function (l, all) { return l.filter(function (h) { return all ? h.active || tot.head[h.id] : tot.head[h.id]; }).map(function (h) { return L(esc(h.name), tot.head[h.id] || 0, 'ind'); }).join(''); };
      var stm = '<table class="pl"><tr><th></th><th class="r">Amount</th><th class="r">% of net revenue</th><th class="r">Per trip</th><th class="r">Per km' + (tot.km ? '<div class="thn">' + kmS(Math.round(tot.km)) + ' km run</div>' : '') + '</th></tr>' +
        Hd('Revenue') + L('Collection', tot.gross, 'ind', 'Including commission and GST · ' + tot.nCol + ' of ' + tot.trips + ' trips entered') + L('Less GST', tot.gst, 'ind', 'GST % from Masters &gt; GST &amp; Commission', true) + L('Net revenue (excluding GST)', tot.net, 'sum') +
        Hd('Operating expenses') + L('Booking commission', tot.comm, 'ind', 'Commission % of fare excluding GST') + L('Energy (charging)', tot.energy, 'ind', units(tot.kwh) + ' kWh × unit price (excl. GST)') + L('Pilot pay · weekly', tot.pw, 'ind', Object.keys(tot.nw).length + ' pilots, every trip at their weekly per-trip amount') + L('Pilot pay · monthly', tot.pm, 'ind', Object.keys(tot.nw).length + ' pilots, every trip at their monthly per-trip amount') + (tot.padj ? L('Pilot bonuses and deductions', tot.padj, 'ind', 'From Payments') : '') + L('Tolls', tot.toll, 'ind', 'Daily FASTag wallet debits') + L('Amenities', tot.amen, 'ind', 'Passengers × amenity budget') + L('Vehicle Maintenance', tot.maint, 'ind', kmS(Math.round(tot.km)) + ' km run (odometer) × rate per km' + (tot.noKm ? ' · ' + tot.noKm + ' trips without readings' : '')) + hRows(oh) + L('Total operating expenses', tot.opx, 'sum') +
        L('Contribution (after operating expenses)', tot.contrib, 'sum2') +
        Hd('Management expenses') + hRows(mh, true) + L('Total management expenses', tot.mgmt, 'sum') +
        L('EBITDA', tot.ebitda, 'big', 'Before interest, depreciation and tax') + loanLines('intBy', 'Interest') + L('Less interest on loans', tot.interest, loanList.length > 1 ? 'sum' : 'ind', 'Interest builds up day by day from each loan\'s start date', true) +
        L('Profit before depreciation and tax', tot.pbdt, 'big') +
        Hd('Cash flow (not an expense)') + loanLines('prinBy', 'Principal') + L('Loan principal repaid', tot.principal, loanList.length > 1 ? 'sum' : 'ind', 'Principal builds up day by day, like interest', true) + L('Cash left after full EMI', tot.cash, 'sum') + '</table>';
      var mcols = '<th class="r">Trips</th><th class="r">Net revenue</th><th class="r">Operating expenses</th><th class="r">Management</th><th class="r">EBITDA</th><th class="r">Interest</th><th class="r">PBDT</th><th class="r">Principal</th><th class="r">Cash after EMI</th></tr>';
      var mcell = function (o) { return '<td class="r">' + o.trips + '</td><td class="r">' + rup(o.net) + '</td><td class="r">' + rup(o.opx) + '</td><td class="r">' + rup(o.mgmt) + '</td><td class="r' + neg(o.ebitda) + '"><b>' + rupS(o.ebitda) + '</b></td><td class="r">' + rup(o.interest) + '</td><td class="r' + neg(o.pbdt) + '"><b>' + rupS(o.pbdt) + '</b></td><td class="r">' + rup(o.principal) + '</td><td class="r' + neg(o.cash) + '">' + rupS(o.cash) + '</td>'; };
      var perHtml = '<table><tr><th>' + (by === 'day' ? 'Date' : by === 'week' ? 'Week (Mon–Sun)' : 'Month') + '</th>' + mcols + periods.map(function (o) { return '<tr><td class="nw">' + esc(o.label) + '</td>' + mcell(o) + '</tr>'; }).join('') + '<tr class="total"><td>Total</td>' + mcell(tot) + '</tr></table>';
      // ----- warnings -----
      var noCol = tot.trips - tot.nCol, missT = 0; for (var x = from; x <= to && x < today(); x = addDays(x, 1)) if (!tolls.some(function (y) { return y.on_date === x; }) && all.some(function (y) { return y.travel_date === x; })) missT++;
      var W = [], gl = S.admin ? ' Add it in <a href="#rev">Masters &gt; GST &amp; Commission</a>.' : '';
      if (tot.noG) W.push('No GST % in effect for ' + tot.noG + ' trip' + (tot.noG > 1 ? 's' : '') + ', so no GST is taken out of their collection.' + gl);
      if (tot.noC) W.push('No booking commission % in effect for ' + tot.noC + ' trip' + (tot.noC > 1 ? 's' : '') + ', so their commission is counted as zero.' + gl);
      if (noCol) W.push(noCol + ' trip' + (noCol > 1 ? 's have' : ' has') + ' no collection entered.');
      if (tot.noPrice) W.push(tot.noPrice + ' charging entr' + (tot.noPrice > 1 ? 'ies have' : 'y has') + ' no unit price in effect, so not costed.');
      if (missT) W.push('Tolls not entered for ' + missT + ' day' + (missT > 1 ? 's' : '') + ' with trips.');
      if (tot.noKm) W.push(tot.noKm + ' trip' + (tot.noKm > 1 ? 's have' : ' has') + ' no starting or ending odometer reading, so ' + (tot.noKm > 1 ? 'their' : 'its') + ' Vehicle Maintenance is not counted.');
      if (!(S.rrates || []).some(function (r) { return r.kind === 'maint'; })) W.push('No Vehicle Maintenance rate yet.' + (S.admin ? ' Add it in <a href="#maint">Masters &gt; Vehicle Maintenance Rate</a>.' : ''));
      if (tot.noPax) W.push(tot.noPax + ' trip' + (tot.noPax > 1 ? 's have' : ' has') + ' no seats left over entered, so amenities are not counted.');
      if (!(S.loans || []).length) W.push('No loans entered yet, so interest and principal are zero. ' + (S.admin ? 'Add them in <a href="#loans">Operations &gt; Loans &amp; EMI</a>.' : ''));
      var note = 'Net revenue = collection less GST. Booking commission = commission % of the fare excluding GST, counted as a cost. Both rates come from Masters > GST & Commission. Per km = amount ÷ odometer km run (the same km as Vehicle Maintenance). Pilot pay = every trip at each pilot\'s weekly per-trip amount plus every trip at their monthly per-trip amount (Masters > Pilots), plus bonuses and deductions. Expenses spread over months count only their share in these dates; interest on loans builds up day by day from each loan\'s start date (each EMI\'s interest covers the days since the previous EMI); principal is spread the same way. ' + 'Vehicle Maintenance = odometer km run × the rate per km (Masters > Vehicle Maintenance Rate). ' + 'Depreciation and tax are not included.';
      var any = tot.trips || tot.opx || tot.mgmt || tot.interest;
      var h = '<div class="row"><h2>Profit &amp; Loss</h2><span class="sp"></span>' + rangeBar('pl', from, O.to, presetsPL()) + '</div>' +
        '<div class="row"><span class="sp"></span>' +
        '<button class="btn g" id="pl-dl"' + (any ? '' : ' disabled title="Nothing in these dates"') + '>Download Excel</button><button class="btn" id="pl-pdf"' + (any ? '' : ' disabled title="Nothing in these dates"') + '>Download PDF</button></div>' +
        '<p class="muted small" style="margin-top:-6px"><b>' + esc(rangeLabel(from, to)) + '</b> (' + nd + ' day' + (nd > 1 ? 's' : '') + ')' + (soFar ? ' · so far, up to today' : '') + ' · entire fleet' + (from === fyStart(from) && O.to === (+from.slice(0, 4) + 1) + '-03-31' ? ' · financial year ' + from.slice(0, 4) + '–' + O.to.slice(2, 4) : '') + '. Before depreciation and tax.</p>' +
        '<div class="grid k4">' + kpi(rup(tot.net), 'Net revenue', tot.trips + ' trips') + kpi('<span class="' + neg(tot.ebitda) + '">' + rupS(tot.ebitda) + '</span>', 'EBITDA', pc(tot.ebitda) + ' of net revenue') + kpi('<span class="' + neg(tot.pbdt) + '">' + rupS(tot.pbdt) + '</span>', 'Profit before depreciation & tax', pc(tot.pbdt) + ' of net revenue') + kpi('<span class="' + neg(tot.cash) + '">' + rupS(tot.cash) + '</span>', 'Cash left after full EMI', 'PBDT − principal ' + rup(tot.principal)) + '</div>' +
        (W.length ? '<div class="warn" style="margin-bottom:14px">⚠ ' + W.join('<br>⚠ ') + '</div>' : '');
      if (!any) h += '<div class="card"><p class="empty">No trips or expenses in these dates.</p></div>';
      else h += '<div class="card scroll"><h3>Statement</h3>' + stm + '<p class="sub" style="margin:10px 0 0">' + esc(note) + '</p></div>' +
        '<div class="card scroll"><h3>' + (by === 'day' ? 'Day by day' : by === 'week' ? 'Week by week' : 'Month by month') + '</h3>' + perHtml + '</div>' +
        '';
      main.innerHTML = h;
      bindRange('pl', function (f, t) { O.from = f; O.to = t; }, presetsPL());
      var flt = [], r2 = function (v) { return Math.round(v * 100) / 100; };
      var lines = function (o) { var l = [['Revenue'], ['Collection (incl. commission and GST)', r2(o.gross)], ['Less GST', r2(-o.gst)], ['Net revenue (excluding GST)', r2(o.net)], [], ['Operating expenses'], ['Booking commission', r2(o.comm)], ['Energy (charging)', r2(o.energy)], ['Pilot pay - weekly', r2(o.pw)], ['Pilot pay - monthly', r2(o.pm)], ['Pilot bonuses and deductions', r2(o.padj)], ['Tolls', r2(o.toll)], ['Amenities', r2(o.amen)], ['Vehicle Maintenance (km x rate per km)', r2(o.maint)]];
        oh.forEach(function (hh) { if (o.head[hh.id]) l.push([hh.name, r2(o.head[hh.id])]); }); l.push(['Total operating expenses', r2(o.opx)], ['Contribution (after operating expenses)', r2(o.contrib)], [], ['Management expenses']);
        mh.forEach(function (hh) { if (hh.active || o.head[hh.id]) l.push([hh.name, r2(o.head[hh.id] || 0)]); }); l.push(['Total management expenses', r2(o.mgmt)], [], ['EBITDA', r2(o.ebitda)], ['Less interest on loans', r2(-o.interest)]);
        (S.loans || []).forEach(function (ln) { if (o.intBy[ln.id]) l.push(['  Interest - ' + loanName(ln), r2(-o.intBy[ln.id])]); });
        l.push(['Profit before depreciation and tax', r2(o.pbdt)], [], ['Cash flow'], ['Loan principal repaid', r2(-o.principal)]);
        (S.loans || []).forEach(function (ln) { if (o.prinBy[ln.id]) l.push(['  Principal - ' + loanName(ln), r2(-o.prinBy[ln.id])]); });
        l.push(['Cash left after full EMI', r2(o.cash)]); return l; };
      $('pl-dl').onclick = function () {
        var out = [['Profit & Loss (before depreciation and tax) · ' + rangeLabel(from, to) + (flt.length ? ' · ' + flt.join(' · ') : '')], ['Generated on ' + genStamp() + ' by ' + S.email], [note], [], ['Line', 'Amount (Rs)']].concat(lines(tot));
        var hd = ['Trips', 'Net revenue (Rs)', 'Operating expenses (Rs)', 'Management (Rs)', 'EBITDA (Rs)', 'Interest (Rs)', 'PBDT (Rs)', 'Principal (Rs)', 'Cash after EMI (Rs)'], ln = function (o, k) { return [k, o.trips, r2(o.net), r2(o.opx), r2(o.mgmt), r2(o.ebitda), r2(o.interest), r2(o.pbdt), r2(o.principal), r2(o.cash)]; };
        out.push([], [by === 'day' ? 'Date' : by === 'week' ? 'Week starting' : 'Month'].concat(hd)); periods.forEach(function (o) { out.push(ln(o, o.key)); }); out.push(ln(tot, 'Total'));
        out.push([], ['Expenses counted'], ['Date', 'Head', 'Type', 'Coach', 'Description', 'Bill no.', 'Amount paid (Rs)', 'Spread', 'In these dates (Rs)']);
        exps.forEach(function (e) { var hh = HD(e.head_id) || {}; if (cf && e.coach_id && O.coach.indexOf(String(e.coach_id)) < 0) return; out.push([e.on_date, hh.name, hh.kind, e.coach_id ? (C(e.coach_id) || {}).reg_no : 'Whole fleet', e.description || '', e.bill_no || '', Number(e.amount), spreadLabel(e.spread_months), r2(expIn(e, from, to))]); });
        out.push([], ['EMIs'], ['Due date', 'Loan', 'Interest (Rs)', 'Principal (Rs)', 'Interest in these dates (Rs)', 'Principal in these dates (Rs)']);
        emis.forEach(function (m) { var l = loanOf[m.loan_id]; if (!l) return; out.push([m.due_date, loanLabel(l), Number(m.interest), Number(m.principal), r2(emiIn(m, from, to, 'interest')), r2(emiIn(m, from, to, 'principal'))]); });
        csv('EVGO-profit-loss-' + from + '-to-' + to + (cf ? '-filtered' : '') + '.csv', out);
      };
      $('pl-pdf').onclick = function () {
        openPdf(function (w, logo) {
          var t = function (v) { return v.replace(/^<table class="pl">/, '<table class="t pls">').replace(/^<table>/, '<table class="t">').replace(/<div class="sub">/g, '<div class="m">').replace(/<tr class="total">/g, '<tr class="tot">'); };
          var body = pdfTop(logo, 'Profit & Loss Statement', 'Before depreciation and tax · ' + rangeLabel(from, to) + ' (' + nd + ' day' + (nd > 1 ? 's' : '') + ')', [['Generated on', genStamp()], ['Prepared by', S.email]]) +
            '<p class="m" style="margin:10px 0 0">' + esc(cf ? flt.join(' · ') : 'Entire fleet') + '</p>' +
            '<div class="kp"><div><span>Net revenue</span><b>' + rup(tot.net) + '</b><i>' + tot.trips + ' trips</i></div><div><span>EBITDA</span><b>' + rupS(tot.ebitda) + '</b><i>' + pc(tot.ebitda) + ' of revenue</i></div><div><span>PBDT</span><b>' + rupS(tot.pbdt) + '</b><i>' + pc(tot.pbdt) + ' of revenue</i></div><div><span>Cash after EMI</span><b>' + rupS(tot.cash) + '</b><i>principal ' + rup(tot.principal) + '</i></div></div>' +
            '<h2>Statement</h2>' + t(stm) + '<p class="note">' + esc(note) + '</p>' +
            '<h2>' + (by === 'day' ? 'Day by day' : by === 'week' ? 'Week by week' : 'Month by month') + '</h2>' + t(perHtml) + '' +
            '<div class="keep">' + pdfSign([['Prepared by', 'Accounts'], ['Checked by', 'Finance'], ['Approved by', 'Authorised signatory']]) + '</div>' +
            '<footer><span>EVGO Private Limited · Profit &amp; Loss · ' + esc(rangeLabel(from, to)) + '</span><span>Computer-generated statement</span></footer>';
          pdfOut(w, 'EVGO Profit and Loss ' + from + ' to ' + to, body);
        });
      };
    });
  }

  // ---------- Occupancy & ASP ----------
  // Reads the Trip Register only. Occupancy = seats sold / seats offered; ASP = collection / seats sold.
  // Only trips with "Seats left over" entered (and a seat count) count towards occupancy; ASP also needs the collection.
  function occLvl(p) { return p == null ? 'na' : p >= 85 ? 'hi' : p >= 65 ? 'md' : 'lo'; }
  function occBar(p) { return '<div class="obar o-' + occLvl(p) + '"><i style="width:' + Math.min(100, Math.round(p || 0)) + '%"></i></div>'; }
  function vOcc() {
    var O = S.oc, from = O.from, to = O.to, nd = Math.round((parse(to) - parse(from)) / 864e5) + 1;
    return fresh(loadTrips(from, to)).then(function (all) {
      var has = function (l, v) { return !l.length || l.indexOf(String(v)) >= 0; };
      var trips = all.filter(function (t) { return t.status === 'completed' && has(O.coach, t.coach_id) && has(O.svc, t.service_id); });
      sortTrips(trips);
      var tot = occSum(trips), missing = trips.filter(function (t) { return !occ(t); }).length;
      var group = function (keyOf, labelOf, order) {
        var m = {}; trips.forEach(function (t) { var k = keyOf(t); (m[k] || (m[k] = [])).push(t); });
        var keys = Object.keys(m); keys.sort(order || function (a, b) { return a < b ? -1 : a > b ? 1 : 0; });
        return keys.map(function (k) { var o = occSum(m[k]); o.key = k; o.label = labelOf(k, m[k]); o.trips = m[k].length; return o; });
      };
      // The summary table follows the dates chosen: day by day up to 31 days, week by week up to ~4 months, then month by month.
      var by = nd <= 31 ? 'day' : nd <= 124 ? 'week' : 'month', pk = by === 'week' ? function (t) { return weekStart(t.travel_date); } : by === 'month' ? function (t) { return monthStart(t.travel_date); } : function (t) { return t.travel_date; };
      var pl = by === 'week' ? function (k) { var a = k < from ? from : k, e = addDays(k, 6); e = e > to ? to : e; return a === e ? fmt(a, true) : fmt(a) + ' – ' + fmt(e); } : by === 'month' ? function (k) { return monthName(k); } : function (k) { return fmt(k, true); };
      var periods = group(pk, pl);
      var bySvc = group(function (t) { return hhmm(depOf(t)) + '|' + tripRoute(t); }, function (k) { var p = k.split('|'); return p[0] + ' · ' + p[1]; });
      var byRoute = group(function (t) { return tripRoute(t); }, function (k) { return k; });
      var byCoach = group(function (t) { return t.coach_id; }, function (k) { return (C(+k) || {}).reg_no || '?'; });
      var byDow = group(function (t) { return (parse(t.travel_date).getUTCDay() + 6) % 7; }, function (k) { return DOWL[(+k + 1) % 7]; });
      var byTime = group(function (t) { return hhmm(depOf(t)); }, function (k) { return k; });
      var best = periods.filter(function (o) { return o.pct != null; }).sort(function (a, b) { return b.pct - a.pct; });
      var rowsHtml = function (list, first, total) {
        return '<table><tr><th>' + first + '</th><th class="r">Trips</th><th class="r">Seats sold</th><th>Occupancy</th><th class="r">Collection</th><th class="r">Avg collection<div class="thn">per trip</div></th><th class="r">ASP<div class="thn">Including Commission and GST</div></th></tr>' + list.map(function (o) {
          return '<tr><td>' + esc(o.label) + '</td><td class="r">' + o.trips + '</td><td class="r">' + (o.n ? o.sold + ' / ' + o.seats : '—') + '</td><td class="oc"><b>' + pctS(o.pct) + '</b>' + occBar(o.pct) + '</td><td class="r">' + (o.nc ? inr2(o.col) : '—') + '</td><td class="r">' + (o.nc ? inr2(o.col / o.nc) : '—') + '</td><td class="r">' + inr2(o.asp) + '</td></tr>';
        }).join('') + (total ? '<tr class="total"><td>Total</td><td class="r">' + trips.length + '</td><td class="r">' + (tot.n ? tot.sold + ' / ' + tot.seats : '—') + '</td><td class="oc"><b>' + pctS(tot.pct) + '</b></td><td class="r">' + (tot.nc ? inr2(tot.col) : '—') + '</td><td class="r">' + (tot.nc ? inr2(tot.col / tot.nc) : '—') + '</td><td class="r">' + inr2(tot.asp) + '</td></tr>' : '') + '</table>';
      };
      // Calendar: one small month grid per month in the dates chosen, each day coloured by occupancy.
      var dayMap = {}; group(function (t) { return t.travel_date; }, function (k) { return k; }).forEach(function (o) { dayMap[o.key] = o; });
      var cal = '', m0 = monthStart(from), mN = 0;
      for (var m = m0; m <= to && mN < 6; m = addMonths(m, 1), mN++) {
        var wd = (parse(m).getUTCDay() + 6) % 7, last = monthEnd(m), cells = '';
        for (var i = 0; i < wd; i++) cells += '<span></span>';
        for (var d = m; d <= last; d = addDays(d, 1)) {
          var o = dayMap[d], inR = d >= from && d <= to;
          cells += '<span class="cd o-' + (inR && o ? occLvl(o.pct) : 'na') + (inR ? '' : ' out') + '" title="' + esc(fmt(d, true, true) + (o ? ' · ' + o.trips + ' trips · occupancy ' + pctS(o.pct) + ' · collection ' + (o.nc ? inr2(o.col) : '—') + ' · ASP ' + inr2(o.asp) : ' · no trips')) + '"><b>' + parse(d).getUTCDate() + '</b>' + (inR && o ? '<i>' + pctS(o.pct) + '</i><small>' + (o.nc ? inr2(o.col) : '') + '</small>' : '') + '</span>';
        }
        cal += '<div class="ocal"><h4>' + monthName(m) + '</h4><div class="ocg">' + ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(function (x) { return '<span class="dow">' + x + '</span>'; }).join('') + cells + '</div></div>';
      }
      // Day-wise, service-wise: one row per trip (date x service), with a total for each day, to cross-check with the booking software.
      var dsDays = []; (function () { var cur = null; trips.forEach(function (t) { if (!cur || cur.d !== t.travel_date) dsDays.push(cur = { d: t.travel_date, l: [] }); cur.l.push(t); }); })();
      var dsHtml = function () {
        var n = function (v) { return v == null || v === '' ? '—' : v; };
        return '<table class="ds"><tr><th>Date</th><th>Service no.</th><th>Coach</th><th class="r">Seats</th><th class="r">Left over</th><th class="r">Seats sold</th><th>Occupancy</th><th class="r">Collection</th><th class="r">ASP<div class="thn">Including Commission and GST</div></th></tr>' + dsDays.map(function (g) {
          var s = occSum(g.l);
          return g.l.map(function (t, i) {
            var o = occ(t);
            return '<tr' + (i ? '' : ' class="dsf"') + '>' + (i ? '' : '<td rowspan="' + g.l.length + '" class="dsd"><b>' + esc(fmt(g.d, true)) + '</b></td>') + '<td style="white-space:nowrap">' + esc(tripCode(t) || tripLabel(t)) + '</td><td style="white-space:nowrap">' + esc((C(t.coach_id) || {}).reg_no || '—') + '</td><td class="r">' + n(seatsOf(t)) + '</td><td class="r">' + n(t.seats_left) + '</td><td class="r">' + (o ? o.sold : '—') + '</td><td class="oc"><b>' + (o ? pctS(o.pct) : '—') + '</b>' + (o ? occBar(o.pct) : '') + '</td><td class="r">' + (t.collection == null ? '—' : inr2(t.collection)) + '</td><td class="r">' + (o && o.asp != null ? inr2(o.asp) : '—') + '</td></tr>';
          }).join('') + '<tr class="dst"><td></td><td colspan="2">Day total · ' + g.l.length + ' trip' + (g.l.length > 1 ? 's' : '') + '</td><td class="r">' + (s.n ? s.seats : '—') + '</td><td class="r">' + (s.n ? s.seats - s.sold : '—') + '</td><td class="r">' + (s.n ? s.sold : '—') + '</td><td class="oc"><b>' + pctS(s.pct) + '</b></td><td class="r">' + (s.nc ? inr2(s.col) : '—') + '</td><td class="r">' + inr2(s.asp) + '</td></tr>';
        }).join('') + '<tr class="total"><td>Total</td><td colspan="2">' + trips.length + ' trips · ' + dsDays.length + ' day' + (dsDays.length > 1 ? 's' : '') + '</td><td class="r">' + (tot.n ? tot.seats : '—') + '</td><td class="r">' + (tot.n ? tot.seats - tot.sold : '—') + '</td><td class="r">' + (tot.n ? tot.sold : '—') + '</td><td class="oc"><b>' + pctS(tot.pct) + '</b></td><td class="r">' + (tot.nc ? inr2(tot.col) : '—') + '</td><td class="r">' + inr2(tot.asp) + '</td></tr></table>';
      };
      var unsold = tot.n ? tot.seats - tot.sold : 0;
      var h = '<div class="row"><h2>Occupancy &amp; ASP</h2><span class="sp"></span>' + rangeBar('oc', from, to) + '</div>' +
        '<div class="row">' +
        msel('ocoach', S.coaches, O.coach, function (c) { return c.reg_no; }, 'All coaches', 'coaches') + msel('osvc', S.services, O.svc, svcLabel, 'All services', 'services') +
        (O.coach.length + O.svc.length ? '<button type="button" class="linkbtn" id="oc-clear">Clear filters</button>' : '') + '<span class="sp"></span>' +
        '<button class="btn g" id="oc-dl"' + (trips.length ? '' : ' disabled title="No trips in these dates"') + '>Download Excel</button><button class="btn" id="oc-pdf"' + (trips.length ? '' : ' disabled title="No trips in these dates"') + '>Download PDF</button>' + '</div>' +
        '<p class="muted small" style="margin-top:-6px"><b>' + esc(rangeLabel(from, to)) + '</b> (' + nd + ' day' + (nd > 1 ? 's' : '') + '). Occupancy = seats sold ÷ seats. ASP (average selling price) = collection ÷ seats sold, <b>Including Commission and GST</b>.</p>' +
        '<div class="grid k4">' + kpi(pctS(tot.pct), 'Occupancy') + kpi(tot.n ? tot.sold.toLocaleString('en-IN') + ' / ' + tot.seats.toLocaleString('en-IN') : '—', 'Seats sold / seats') + kpi(tot.nc ? inr2(tot.col) : '—', 'Collection') + kpi(inr2(tot.asp), 'ASP · Including Commission and GST') + '</div>' +
        '<div class="grid k4">' + kpi(tot.nc ? inr2(tot.col / tot.nc) : '—', 'Average collection per trip') + kpi(unsold.toLocaleString('en-IN'), 'Seats left over') +
        kpi(tot.asp && unsold ? inr2(unsold * tot.asp) : '—', 'Left-over seats at ASP (Including Commission and GST)') + kpi(best.length ? esc(pctS(best[0].pct)) + ' <small>' + esc(best[0].label) + '</small>' : '—', 'Best ' + (by === 'day' ? 'day' : by)) + '</div>' +
        (missing ? '<div class="warn" style="margin-bottom:14px">⚠ ' + missing + ' of ' + trips.length + ' trip' + (trips.length > 1 ? 's' : '') + ' in these dates ' + (missing > 1 ? 'have' : 'has') + ' no seats left over entered yet (or the coach has no No. of Seats), so ' + (missing > 1 ? 'they are' : 'it is') + ' not counted. Add it from the <a href="#trips">Trip Register</a>.</div>' : '');
      if (!trips.length) h += '<div class="card"><p class="empty">' + (all.length && (O.coach.length || O.svc.length) ? 'No trips match these filters in these dates. <a href="#occ" id="oc-clear2">Clear filters</a>' : 'No trips in these dates.') + '</p></div>';
      else h += '<div class="card scroll"><h3>' + (by === 'day' ? 'Day by day' : by === 'week' ? 'Week by week' : 'Month by month') + '</h3>' + rowsHtml(periods, by === 'day' ? 'Date' : by === 'week' ? 'Week (Mon–Sun)' : 'Month', true) + '</div>' +
        '<div class="card"><h3>Calendar</h3><p class="sub" style="margin-top:-4px">Each day shows occupancy and collection. <span class="lg o-hi">85% and above</span> <span class="lg o-md">65–84%</span> <span class="lg o-lo">below 65%</span> <span class="lg o-na">no data</span></p><div class="ocals">' + cal + '</div></div>' +
        '<div class="card scroll"><h3>Day-wise, service-wise</h3><p class="sub" style="margin-top:-4px">One line for each service run on each day, with a total for each day. Use it to cross-check with the booking software.</p>' + dsHtml() + '</div>' +
        '<div class="card scroll"><h3>By service</h3>' + rowsHtml(bySvc, 'Service') + '</div>' +
        '<div class="card scroll"><h3>By route</h3>' + rowsHtml(byRoute, 'Route') + '</div><div class="card scroll"><h3>By departure time</h3>' + rowsHtml(byTime, 'Departs') + '</div>' +
        '<div class="card scroll"><h3>By coach</h3>' + rowsHtml(byCoach, 'Coach') + '</div><div class="card scroll"><h3>By day of the week</h3>' + rowsHtml(byDow, 'Day', false) + '</div>';
      main.innerHTML = h;
      bindRange('oc', function (f, t) { O.from = f; O.to = t; });
      bindMsel('ocoach', function (v) { O.coach = v; route_(); });
      bindMsel('osvc', function (v) { O.svc = v; route_(); });
      ['oc-clear', 'oc-clear2'].forEach(function (id) { if ($(id)) $(id).onclick = function (e) { e.preventDefault(); O.coach = []; O.svc = []; route_(); }; });
      var flt = dlFilters('oc').filters;
      if ($('oc-dl')) $('oc-dl').onclick = function () {
        var r = Math.round, out = [['Occupancy & ASP · ' + rangeLabel(from, to) + (flt.length ? ' · ' + flt.join(' · ') : '')], [], [by === 'day' ? 'Date' : by === 'week' ? 'Week starting' : 'Month', 'Trips', 'Seats', 'Seats sold', 'Occupancy %', 'Collection (Rs)', 'Avg collection per trip (Rs)', 'ASP (Rs, Including Commission and GST)']];
        periods.forEach(function (o) { out.push([o.key, o.trips, o.seats || '', o.n ? o.sold : '', o.pct == null ? '' : r(o.pct * 10) / 10, o.nc ? o.col : '', o.nc ? r(o.col / o.nc) : '', o.asp == null ? '' : r(o.asp * 100) / 100]); });
        out.push(['Total', trips.length, tot.seats || '', tot.n ? tot.sold : '', tot.pct == null ? '' : r(tot.pct * 10) / 10, tot.nc ? tot.col : '', tot.nc ? r(tot.col / tot.nc) : '', tot.asp == null ? '' : r(tot.asp * 100) / 100], [], ['Day-wise, service-wise'],
          ['Travel date', 'Day', 'Departure', 'Service no.', 'Route', 'Coach', 'No. of Seats', 'Seats left over', 'Seats sold', 'Occupancy %', 'Collection (Rs)', 'ASP (Rs, Including Commission and GST)']);
        dsDays.forEach(function (g) {
          g.l.forEach(function (t) { var o = occ(t); out.push([t.travel_date, DOW[parse(t.travel_date).getUTCDay()], hhmm(depOf(t)), tripCode(t), tripRoute(t), (C(t.coach_id) || {}).reg_no, seatsOf(t) || '', t.seats_left == null ? '' : t.seats_left, o ? o.sold : '', o ? r(o.pct * 10) / 10 : '', t.collection == null ? '' : Number(t.collection), o && o.asp != null ? r(o.asp * 100) / 100 : '']); });
          var s = occSum(g.l); out.push([g.d, 'Day total', '', g.l.length + ' trip' + (g.l.length > 1 ? 's' : ''), '', '', s.n ? s.seats : '', s.n ? s.seats - s.sold : '', s.n ? s.sold : '', s.pct == null ? '' : r(s.pct * 10) / 10, s.nc ? s.col : '', s.asp == null ? '' : r(s.asp * 100) / 100]);
        });
        out.push(['Total', '', '', trips.length + ' trips', '', '', tot.n ? tot.seats : '', tot.n ? tot.seats - tot.sold : '', tot.n ? tot.sold : '', tot.pct == null ? '' : r(tot.pct * 10) / 10, tot.nc ? tot.col : '', tot.asp == null ? '' : r(tot.asp * 100) / 100]);
        csv('EVGO-occupancy-asp-' + from + '-to-' + to + (flt.length ? '-filtered' : '') + '.csv', out);
      };
      if ($('oc-pdf')) $('oc-pdf').onclick = function () {
        openPdf(function (w, logo) {
          var t = function (x) { return x.replace('<table>', '<table class="t">').replace(/<div class="obar[^"]*"><i[^>]*><\/i><\/div>/g, '').replace(/<tr class="total">/g, '<tr class="tot">').replace(/class="oc"/g, 'class="r"').replace(/<th>Occupancy<\/th>/g, '<th class="r">Occupancy</th>').replace(/<div class="thn">Including[^<]*<\/div>/g, '<div class="thn">incl. Commission &amp; GST</div>').replace(/<div class="thn">/g, '<div style="font-size:7.5px;font-weight:500;text-transform:none;letter-spacing:0">'); };
          var body = pdfTop(logo, 'Occupancy & ASP Report', (O.coach.length || O.svc.length ? 'Filtered · ' : '') + rangeLabel(from, to) + ' (' + nd + ' day' + (nd > 1 ? 's' : '') + ')', [['Generated on', genStamp()], ['Prepared by', S.email]]) +
            (flt.length ? '<p class="m" style="margin:10px 0 0">' + esc(flt.join(' · ')) + '</p>' : '') +
            '<div class="kp"><div><span>Occupancy</span><b>' + pctS(tot.pct) + '</b><i>' + (tot.n ? tot.sold + ' of ' + tot.seats + ' seats sold' : 'no data') + '</i></div><div><span>Collection</span><b>' + (tot.nc ? inr2(tot.col) : '—') + '</b><i>' + tot.nc + ' trips</i></div><div><span>ASP</span><b>' + inr2(tot.asp) + '</b><i>Including Commission and GST</i></div><div><span>Trips</span><b>' + trips.length + '</b><i>' + (missing ? missing + ' without data' : 'all with data') + '</i></div></div>' +
            '<h2>' + (by === 'day' ? 'Day by day' : by === 'week' ? 'Week by week' : 'Month by month') + '</h2>' + t(rowsHtml(periods, by === 'day' ? 'Date' : by === 'week' ? 'Week (Mon–Sun)' : 'Month', true)) +
            '<style>.pcal{display:grid;grid-template-columns:repeat(2,1fr);gap:14px;margin-top:4px}.ocal{page-break-inside:avoid}.ocal h4{margin:0 0 4px;font-size:11px;color:#0b1f4d}.ocg{display:grid;grid-template-columns:repeat(7,1fr);gap:3px}.ocg .dow{font-size:8.5px;color:#4b5875;text-align:center}' +
            '.ocg .cd{border-radius:5px;padding:3px 4px;min-height:40px;display:flex;flex-direction:column;line-height:1.15}.ocg .cd b{font-size:8px;color:#4b5875;font-weight:600}.ocg .cd i{font-style:normal;font-weight:800;font-size:10px;color:#0b1f4d}.ocg .cd small{font-size:7.5px;color:#334155}' +
            '.o-hi{background:#dcf5e5}.o-md{background:#e0edfb}.o-lo{background:#fdf0d5}.o-na{background:#f3f5f8}.cd.out{opacity:.35}.lg{display:inline-block;padding:1px 7px;border-radius:99px;font-size:9px;margin-right:4px;color:#334155}</style>' +
            '<div style="page-break-inside:avoid"><h2>Calendar</h2><p class="m" style="margin:0 0 6px">Each day shows occupancy and collection. <span class="lg o-hi">85% and above</span><span class="lg o-md">65–84%</span><span class="lg o-lo">below 65%</span><span class="lg o-na">no data</span></p><div class="pcal"' + (mN > 1 ? '' : ' style="grid-template-columns:1fr;max-width:460px"') + '>' + cal + '</div></div>' +
            '<h2>Day-wise, service-wise</h2>' + t(dsHtml().replace('<table class="ds">', '<table>')).replace(/<tr class="dst">/g, '<tr class="dst" style="background:#f3f5f8;font-weight:700">').replace(/<td rowspan="(\d+)" class="dsd">/g, '<td rowspan="$1" class="dsd" style="vertical-align:top;white-space:nowrap;border-right:1px solid #e3e8f0">') + '<h2>By service</h2>' + t(rowsHtml(bySvc, 'Service')) + '<h2>By route</h2>' + t(rowsHtml(byRoute, 'Route')) + '<h2>By departure time</h2>' + t(rowsHtml(byTime, 'Departs')) + '<h2>By coach</h2>' + t(rowsHtml(byCoach, 'Coach')) + '<h2>By day of the week</h2>' + t(rowsHtml(byDow, 'Day')) +
            '<p class="note">Occupancy = (seats − seats left over) ÷ seats. ASP = collection ÷ seats sold, Including Commission and GST. Trips without seats left over entered are not counted.</p>' +
            '<footer><span>EVGO Private Limited · Occupancy &amp; ASP · ' + esc(rangeLabel(from, to)) + '</span><span>Computer-generated report</span></footer>';
          pdfOut(w, 'EVGO Occupancy ASP ' + from + ' to ' + to, body);
        });
      };
    });
  }

  // ---------- Odometer Statistics ----------
  // Reads the Trip Register only. Km for a trip = ending reading - starting reading.
  // Energy use (kWh per km, km per kWh) uses only trips that have both km and charging recorded, so missing entries don't skew it.
  // Each coach's readings are also checked trip after trip: a starting reading lower than the previous ending reading,
  // or km between trips (running not on any trip), is shown under "Readings to check".
  function vOdo() {
    var O = S.od, from = O.from, to = O.to, nd = Math.round((parse(to) - parse(from)) / 864e5) + 1;
    // A few days before the dates chosen are read too, so the first trip of each coach can be compared with the one before it.
    return fresh(loadTrips(addDays(from, -10), to)).then(function (raw) {
      raw = raw.filter(function (t) { return t.status === 'completed'; });
      sortTrips(raw);
      var prevEnd = {};
      raw.forEach(function (t) {
        var p = prevEnd[t.coach_id]; t._prev = null; t._gap = null;
        if (p && t.odo_start != null) { t._prev = p; t._gap = Number(t.odo_start) - Number(p.odo_end); }
        if (t.odo_end != null) prevEnd[t.coach_id] = t; else if (t.odo_start != null) prevEnd[t.coach_id] = null; // a trip without an end breaks the chain
      });
      var has = function (l, v) { return !l.length || l.indexOf(String(v)) >= 0; };
      var trips = raw.filter(function (t) { return t.travel_date >= from && has(O.coach, t.coach_id) && has(O.svc, t.service_id) && (!O.pilot.length || O.pilot.indexOf(String(t.pilot1_id)) >= 0 || O.pilot.indexOf(String(t.pilot2_id)) >= 0); });
      return fresh(Promise.all([loadCharges(trips), loadTolls(from, to).catch(function () { return []; })])).then(function (rr) {
        var CH = rr[0], AM = !S.noAmen, TS = tollShare(raw.filter(function (t) { return t.travel_date >= from; }), rr[1]);
        var tu = function (t) { return (CH[t.id] || []).reduce(function (n, c) { return n + Number(c.units); }, 0); };
        // Tolls: the day's wallet debit shared equally among that day's trips. Amenities: passengers x budget per passenger.
        var tx = function (t, k) { var a = amenCost(t) || 0, tl = TS[t.id] || 0; return k === 'toll' ? tl : k === 'amenity' ? a : tl + a; };
        // Cost of a trip's charging = units x unit price in effect on its travel date; null when any of its charging has no price.
        var PR = !S.noPrice, tc = function (t) { var l = CH[t.id] || [], c = 0; for (var i = 0; i < l.length; i++) { var x = chCost(l[i], t); if (x == null) return null; c += x; } return l.length ? c : null; };
        // Usual km for each route (middle value), to spot unusual distances.
        var rk = {}; trips.forEach(function (t) { var k = odoKm(t); if (k > 0) (rk[tripRoute(t)] = rk[tripRoute(t)] || []).push(k); });
        var med = {}; Object.keys(rk).forEach(function (r) { var l = rk[r].sort(function (a, b) { return a - b; }), m = l.length >> 1; if (l.length >= 3) med[r] = l.length % 2 ? l[m] : (l[m - 1] + l[m]) / 2; });
        var checks = [], gapKm = 0;
        trips.forEach(function (t) {
          var k = odoKm(t), m = med[tripRoute(t)], iss = [];
          if (t.odo_start != null && t.odo_end == null) iss.push(['End reading missing', 't-warn']);
          if (t.odo_start == null && t.odo_end != null) iss.push(['Starting reading missing', 't-warn']);
          if (k === 0) iss.push(['0 km', 't-bad']);
          else if (k != null && m && (k > m * 1.3 || k < m * 0.7)) iss.push(['Unusual distance · usual ' + kmS(Math.round(m)) + ' km', 't-bad']);
          if (t._gap != null && t._gap < 0) iss.push(['Start is ' + kmS(-t._gap) + ' km lower than previous end (' + kmS(t._prev.odo_end) + ', ' + fmt(t._prev.travel_date) + ' ' + hhmm(depOf(t._prev)) + ')', 't-bad']);
          if (t._gap != null && t._gap > 5) { gapKm += t._gap; iss.push([kmS(t._gap) + ' km since previous trip ended (not on any trip)', 't-info']); }
          if (iss.length) checks.push({ t: t, iss: iss });
        });
        // Totals for a group of trips.
        var sum = function (list) {
          var o = { trips: list.length, nk: 0, km: 0, u: 0, mk: 0, mu: 0, nm: 0, c: 0, nc: 0, np: 0, ck: 0, cc: 0, cu: 0, xt: 0, xa: 0, xk: 0, xx: 0, rk: 0, rc: 0 };
          list.forEach(function (t) {
            var k = odoKm(t), u = tu(t), c = tc(t), x = tx(t); o.u += u; o.xt += tx(t, 'toll'); o.xa += tx(t, 'amenity'); if (k != null) { o.nk++; o.km += k; if (u > 0 && k > 0) { o.nm++; o.mk += k; o.mu += u; } }
            if (k > 0) { o.xk += k; o.xx += x; if (c != null) { o.rk += k; o.rc += c + x; } }
            if (c != null) { o.nc++; o.c += c; o.cu += u; if (k > 0) { o.ck += k; o.cc += c; } } else if (u > 0) o.np++;
          });
          o.rpk = o.ck ? o.cc / o.ck : null;
          o.xpk = o.xk ? o.xx / o.xk : null; o.allpk = o.rk ? o.rc / o.rk : null; // tolls & amenities per km; running cost per km = (charging + tolls + amenities) / km
          o.avg = o.nk ? o.km / o.nk : null; o.kpk = o.mk ? o.mu / o.mk : null; o.kmpk = o.mu ? o.mk / o.mu : null;
          return o;
        };
        var group = function (keyOf, labelOf, order) {
          var m = {}; trips.forEach(function (t) { [].concat(keyOf(t)).forEach(function (k) { if (k == null) return; (m[k] || (m[k] = [])).push(t); }); });
          var keys = Object.keys(m); keys.sort(order || function (a, b) { return a < b ? -1 : a > b ? 1 : 0; });
          return keys.map(function (k) { var o = sum(m[k]); o.key = k; o.label = labelOf(k, m[k]); o.list = m[k]; return o; });
        };
        var tot = sum(trips);
        var by = nd <= 31 ? 'day' : nd <= 124 ? 'week' : 'month', pk = by === 'week' ? function (t) { return weekStart(t.travel_date); } : by === 'month' ? function (t) { return monthStart(t.travel_date); } : function (t) { return t.travel_date; };
        var pl = by === 'week' ? function (k) { var a = k < from ? from : k, e = addDays(k, 6); e = e > to ? to : e; return a === e ? fmt(a, true) : fmt(a) + ' – ' + fmt(e); } : by === 'month' ? function (k) { return monthName(k); } : function (k) { return fmt(k, true); };
        var periods = group(pk, pl);
        var byCoach = group(function (t) { return t.coach_id; }, function (k) { return (C(+k) || {}).reg_no || '?'; });
        byCoach.forEach(function (o) {
          var rs = o.list.filter(function (t) { return t.odo_start != null; }), re = o.list.filter(function (t) { return t.odo_end != null; });
          o.first = rs.length ? Number(rs[0].odo_start) : null; o.last = re.length ? Number(re[re.length - 1].odo_end) : null;
          o.gap = o.list.reduce(function (n, t) { return n + (t._gap > 5 ? t._gap : 0); }, 0);
        });
        var byRoute = group(function (t) { return tripRoute(t); }, function (k) { return k; });
        var bySvc = group(function (t) { return hhmm(depOf(t)) + '|' + tripRoute(t); }, function (k) { var p = k.split('|'); return p[0] + ' · ' + p[1]; });
        var byPilot = group(function (t) { return [t.pilot1_id, t.pilot2_id]; }, function (k) { return pname(+k); }, function (a, b) { return pname(+a).localeCompare(pname(+b)); });
        var withKm = tot.nk, noRead = trips.filter(function (t) { return t.odo_start == null && t.odo_end == null; }).length;
        var eff = function (o) { return o.kpk == null ? '—' : o.kpk.toFixed(2); }, effR = function (o) { return o.kmpk == null ? '—' : o.kmpk.toFixed(2); };
        var head = function (first, extra) { return '<table><tr><th>' + first + '</th><th class="r">Trips</th><th class="r">With km</th><th class="r">Km</th><th class="r">Avg km<div class="thn">per trip</div></th><th class="r">Units<div class="thn">kWh charged</div></th><th class="r">kWh per km</th><th class="r">Km per kWh</th>' + (PR ? '<th class="r">Cost<div class="thn">of charging</div></th><th class="r">₹ per km</th>' : '') + (extra || '') + '</tr>'; };
        var cells = function (o) { return '<td class="r">' + o.trips + '</td><td class="r">' + o.nk + '</td><td class="r"><b>' + (o.nk ? kmS(o.km) : '—') + '</b></td><td class="r">' + (o.avg == null ? '—' : kmS(Math.round(o.avg))) + '</td><td class="r">' + (o.u ? units(o.u) : '—') + '</td><td class="r">' + eff(o) + '</td><td class="r">' + effR(o) + '</td>' + (PR ? '<td class="r">' + (o.nc ? rup(o.c) : '—') + (o.np ? '<div class="sub">' + o.np + ' not priced</div>' : '') + '</td><td class="r"><b>' + (o.rpk == null ? '—' : rate2(o.rpk)) + '</b></td>' : ''); };
        var rowsHtml = function (list, first, total) {
          return head(first) + list.map(function (o) { return '<tr><td>' + esc(o.label) + '</td>' + cells(o) + '</tr>'; }).join('') + (total ? '<tr class="total"><td>Total</td>' + cells(tot) + '</tr>' : '') + '</table>';
        };
        var coachHtml = head('Coach', '<th class="r">First reading</th><th class="r">Last reading</th><th class="r">Km not on trips</th>') + byCoach.map(function (o) {
          return '<tr><td class="nw">' + esc(o.label) + '</td>' + cells(o) + '<td class="r">' + kmS(o.first) + '</td><td class="r">' + kmS(o.last) + '</td><td class="r">' + (o.gap ? kmS(o.gap) : '—') + '</td></tr>';
        }).join('') + '<tr class="total"><td>Total</td>' + cells(tot) + '<td></td><td></td><td class="r">' + (gapKm ? kmS(gapKm) : '—') + '</td></tr></table>';
        var pilotHtml = head('Pilot') + byPilot.map(function (o) { return '<tr><td>' + esc(o.label) + '</td>' + cells(o) + '</tr>'; }).join('') + '</table>';
        var fixable = !S.ro;
        var checkHtml = '<table><tr><th>Date</th><th>Dep</th><th>Route</th><th>Coach</th><th class="r">Start</th><th class="r">End</th><th class="r">Km</th><th>To check</th>' + (fixable ? '<th></th>' : '') + '</tr>' + checks.map(function (x) {
          var t = x.t;
          return '<tr><td class="nw">' + esc(fmt(t.travel_date, true)) + '</td><td>' + esc(hhmm(depOf(t))) + '</td><td>' + esc(tripRoute(t)) + '</td><td class="nw">' + esc((C(t.coach_id) || {}).reg_no || '') + '</td><td class="r">' + kmS(t.odo_start) + '</td><td class="r">' + kmS(t.odo_end) + '</td><td class="r">' + kmS(odoKm(t)) + '</td><td>' +
            x.iss.map(function (i) { return '<span class="tag ' + i[1] + '">' + esc(i[0]) + '</span>'; }).join(' ') + '</td>' + (fixable ? '<td><a class="iconbtn" href="#add/' + t.id + '">Fix</a></td>' : '') + '</tr>';
        }).join('') + '</table>';
        var nBad = checks.filter(function (x) { return x.iss.some(function (i) { return i[1] !== 't-info'; }); }).length;
        var best = byCoach.filter(function (o) { return o.kpk != null; }).sort(function (a, b) { return a.kpk - b.kpk; });
        var h = '<div class="row"><h2>Odometer Statistics</h2><span class="sp"></span>' + rangeBar('od', from, to) + '</div>' +
          '<div class="row">' + msel('odc', S.coaches, O.coach, function (c) { return c.reg_no; }, 'All coaches', 'coaches') + msel('ods', S.services, O.svc, svcLabel, 'All services', 'services') + msel('odp', S.pilots, O.pilot, function (p) { return p.full_name; }, 'All pilots', 'pilots') +
          (O.coach.length + O.svc.length + O.pilot.length ? '<button type="button" class="linkbtn" id="od-clear">Clear filters</button>' : '') + '<span class="sp"></span>' +
          '<button class="btn g" id="od-dl"' + (trips.length ? '' : ' disabled title="No trips in these dates"') + '>Download Excel</button><button class="btn" id="od-pdf"' + (trips.length ? '' : ' disabled title="No trips in these dates"') + '>Download PDF</button></div>' +
          '<p class="muted small" style="margin-top:-6px"><b>' + esc(rangeLabel(from, to)) + '</b> (' + nd + ' day' + (nd > 1 ? 's' : '') + '). Km = Odometer Reading (Trip Ending) − Odometer Reading (Trip Starting). kWh per km uses trips that have both km and charging recorded.' + (PR ? ' Cost uses each station\'s unit price in effect on the trip\'s date; ₹ per km = cost ÷ km for trips with both. Charging costs exclude GST.' : '') + (AM ? ' Tolls = each day\'s wallet debit shared equally among that day\'s trips; amenities = passengers × amenity budget per passenger.' : '') + '</p>' +
          '<div class="grid k4">' + kpi(withKm ? kmS(tot.km) : '—', 'Km run (on trips)') + kpi(tot.u ? units(tot.u) : '—', 'Units charged (kWh)') + kpi(tot.kpk == null ? '—' : tot.kpk.toFixed(2), 'kWh per km') + kpi(tot.kmpk == null ? '—' : tot.kmpk.toFixed(2), 'Km per kWh') + '</div>' +
          '<div class="grid k4">' + kpi(tot.avg == null ? '—' : kmS(Math.round(tot.avg)), 'Average km per trip') + kpi(withKm + ' of ' + trips.length, 'Trips with both readings') +
          kpi(best.length > 1 ? esc(best[0].kpk.toFixed(2)) + ' <small>' + esc(best[0].label) + '</small>' : '—', 'Most efficient coach (kWh per km)') + kpi(gapKm ? kmS(gapKm) : '0', 'Km between trips (not on any trip)') + '</div>' +
          (PR && tot.u ? '<div class="grid k4">' + kpi(tot.nc ? rup(tot.c) : '—', 'Cost of charging (excl. GST)') + kpi(tot.rpk == null ? '—' : rate2(tot.rpk), 'Cost per km (₹, excl. GST)') + kpi(tot.cu ? rate2(tot.c / tot.cu) : '—', 'Average price per kWh') + kpi(tot.np ? '<span style="color:var(--amber)">' + tot.np + '</span>' : '0', 'Trips with charging not priced') + '</div>' : '') +
          (AM && (tot.xt || tot.xa) ? '<div class="grid k4">' + kpi(rup(tot.xt), 'Tolls (share of these trips)') + kpi(rup(tot.xa), 'Amenities (on these trips)') + kpi(tot.xpk == null ? '—' : rate2(tot.xpk), 'Tolls & amenities per km (₹)') + kpi(tot.allpk == null ? '—' : rate2(tot.allpk), 'Running cost per km (₹): charging + tolls + amenities') + '</div>' : '') +
          (nBad ? '<div class="warn" style="margin-bottom:14px">⚠ ' + nBad + ' trip' + (nBad > 1 ? 's have' : ' has') + ' readings to check. See <a href="#odo" id="od-go">Readings to check</a> below.</div>' : '') +
          (noRead && trips.length ? '<p class="muted small">' + noRead + ' of ' + trips.length + ' trip' + (trips.length > 1 ? 's have' : ' has') + ' no odometer readings yet' + (noRead === trips.length ? '. Readings start from the day this was switched on.' : ', so ' + (noRead > 1 ? 'they are' : 'it is') + ' not counted in km.') + '</p>' : '');
        if (!trips.length) h += '<div class="card"><p class="empty">' + (O.coach.length || O.svc.length || O.pilot.length ? 'No trips match these filters in these dates. <a href="#odo" id="od-clear2">Clear filters</a>' : 'No trips in these dates.') + '</p></div>';
        else h += '<div class="card scroll"><h3>' + (by === 'day' ? 'Day by day' : by === 'week' ? 'Week by week' : 'Month by month') + '</h3>' + rowsHtml(periods, by === 'day' ? 'Date' : by === 'week' ? 'Week (Mon–Sun)' : 'Month', true) + '</div>' +
          '<div class="card scroll"><h3>By coach</h3>' + coachHtml + '<p class="sub" style="margin:8px 0 0">Km not on trips = km between one trip\'s ending reading and the same coach\'s next starting reading (depot runs, workshop visits or trips not entered).</p></div>' +
          '<div class="card scroll"><h3>By route</h3>' + rowsHtml(byRoute, 'Route') + '</div><div class="card scroll"><h3>By service</h3>' + rowsHtml(bySvc, 'Service') + '</div>' +
          '<div class="card scroll"><h3>By pilot</h3>' + pilotHtml + '<p class="sub" style="margin:8px 0 0">Each trip counts for both Pilot 1 and Pilot 2.</p></div>' +
          '<div class="card scroll" id="od-checks"><h3>Readings to check</h3>' + (checks.length ? checkHtml : '<p class="empty">✓ Nothing to check in these dates.</p>') + '</div>';
        main.innerHTML = h;
        bindRange('od', function (f, t) { O.from = f; O.to = t; });
        bindMsel('odc', function (v) { O.coach = v; route_(); });
        bindMsel('ods', function (v) { O.svc = v; route_(); });
        bindMsel('odp', function (v) { O.pilot = v; route_(); });
        ['od-clear', 'od-clear2'].forEach(function (id) { if ($(id)) $(id).onclick = function (e) { e.preventDefault(); O.coach = []; O.svc = []; O.pilot = []; route_(); }; });
        if ($('od-go')) $('od-go').onclick = function (e) { e.preventDefault(); $('od-checks').scrollIntoView({ behavior: 'smooth' }); };
        var r2 = function (x) { return x == null ? '' : Math.round(x * 100) / 100; };
        var sumRow = function (o, label) { return [label, o.trips, o.nk, o.nk ? r2(o.km) : '', o.avg == null ? '' : r2(o.avg), o.u ? r2(o.u) : '', r2(o.kpk), r2(o.kmpk)].concat(PR ? [o.nc ? r2(o.c) : '', r2(o.rpk)] : [], AM ? [r2(o.xt), r2(o.xa), r2(o.xpk), r2(o.allpk)] : []); };
        var sumHead = ['Trips', 'Trips with km', 'Km', 'Avg km per trip', 'Units charged (kWh)', 'kWh per km', 'Km per kWh'].concat(PR ? ['Cost of charging (Rs, excl. GST)', 'Rs per km (excl. GST)'] : [], AM ? ['Tolls (Rs)', 'Amenities (Rs)', 'Tolls & amenities per km (Rs)', 'Running cost per km (Rs, charging + tolls + amenities)'] : []);
        if ($('od-dl')) $('od-dl').onclick = function () {
          var flt = dlFilters('od').filters;
          var out = [['Odometer Statistics · ' + rangeLabel(from, to) + (flt.length ? ' · ' + flt.join(' · ') : '')], ['Generated on ' + genStamp() + ' by ' + S.email], [],
            [by === 'day' ? 'Date' : by === 'week' ? 'Week starting' : 'Month'].concat(sumHead)];
          periods.forEach(function (o) { out.push(sumRow(o, o.key)); }); out.push(sumRow(tot, 'Total'));
          out.push([], ['Coach'].concat(sumHead, ['First reading', 'Last reading', 'Km not on trips']));
          byCoach.forEach(function (o) { out.push(sumRow(o, o.label).concat([o.first == null ? '' : o.first, o.last == null ? '' : o.last, o.gap ? r2(o.gap) : 0])); });
          out.push([], ['Route'].concat(sumHead)); byRoute.forEach(function (o) { out.push(sumRow(o, o.label)); });
          out.push([], ['Service'].concat(sumHead)); bySvc.forEach(function (o) { out.push(sumRow(o, o.label)); });
          out.push([], ['Pilot'].concat(sumHead)); byPilot.forEach(function (o) { out.push(sumRow(o, o.label)); });
          var iss = {}; checks.forEach(function (x) { iss[x.t.id] = x.iss.map(function (i) { return i[0]; }).join('; '); });
          out.push([], ['Trip details'], ['Travel date', 'Day', 'Departure', 'Service no.', 'Route', 'Coach', 'Pilot 1', 'Pilot 2', 'Odometer start (km)', 'Odometer end (km)', 'Km', 'Units charged (kWh)', 'kWh per km', 'Km per kWh'].concat(PR ? ['Cost of charging (Rs, excl. GST)', 'Rs per km (excl. GST)'] : [], AM ? ['Tolls (Rs)', 'Amenities (Rs)'] : [], ['To check']));
          trips.forEach(function (t) { var k = odoKm(t), u = tu(t), c = PR ? tc(t) : null; out.push([t.travel_date, DOW[parse(t.travel_date).getUTCDay()], hhmm(depOf(t)), tripCode(t), tripRoute(t), (C(t.coach_id) || {}).reg_no, pname(t.pilot1_id), t.pilot2_id ? pname(t.pilot2_id) : '', t.odo_start == null ? '' : Number(t.odo_start), t.odo_end == null ? '' : Number(t.odo_end), k == null ? '' : k, u || '', k > 0 && u > 0 ? r2(u / k) : '', k > 0 && u > 0 ? r2(k / u) : ''].concat(PR ? [c == null ? (u > 0 ? 'Not priced' : '') : r2(c), c != null && k > 0 ? r2(c / k) : ''] : [], AM ? [r2(tx(t, 'toll')), r2(tx(t, 'amenity'))] : [], [iss[t.id] || ''])); });
          csv('EVGO-odometer-statistics-' + from + '-to-' + to + '.csv', out);
        };
        if ($('od-pdf')) $('od-pdf').onclick = function () {
          var flt = dlFilters('od').filters;
          openPdf(function (w, logo) {
            var t = function (x) { return x.replace('<table>', '<table class="t">').replace(/<div class="sub">/g, '<div class="m">').replace(/<tr class="total">/g, '<tr class="tot">').replace(/<div class="thn">/g, '<div style="font-size:7.5px;font-weight:500;text-transform:none;letter-spacing:0">'); };
            var chk = checks.length ? '<table class="t trr"><tr><th>Date</th><th>Dep</th><th>Route</th><th>Coach</th><th class="r">Start</th><th class="r">End</th><th class="r">Km</th><th>To check</th></tr>' + checks.map(function (x) {
              var tr = x.t; return '<tr><td class="nw">' + esc(fmt(tr.travel_date, true)) + '</td><td>' + esc(hhmm(depOf(tr))) + '</td><td>' + esc(tripRoute(tr)) + '</td><td class="nw">' + esc((C(tr.coach_id) || {}).reg_no || '') + '</td><td class="r">' + kmS(tr.odo_start) + '</td><td class="r">' + kmS(tr.odo_end) + '</td><td class="r">' + kmS(odoKm(tr)) + '</td><td>' + esc(x.iss.map(function (i) { return i[0]; }).join(' · ')) + '</td></tr>';
            }).join('') + '</table>' : '<p class="note">Nothing to check in these dates.</p>';
            var ann = trips.length <= 400 ? '<h2>Annexure: trips in this period</h2><table class="t tl"><thead><tr><th>Date</th><th>Dep</th><th>Route</th><th>Coach</th><th>Pilot 1</th><th>Pilot 2</th><th class="r">Start</th><th class="r">End</th><th class="r">Km</th><th class="r">kWh</th>' + (PR ? '<th class="r">Cost</th>' : '') + '</tr></thead><tbody>' + trips.map(function (tr) {
              var u = tu(tr), c = PR ? tc(tr) : null; return '<tr><td class="nw">' + esc(fmt(tr.travel_date, true)) + '</td><td>' + esc(hhmm(depOf(tr))) + '</td><td>' + esc(tripRoute(tr)) + '</td><td class="nw">' + esc((C(tr.coach_id) || {}).reg_no || '') + '</td><td>' + esc(pname(tr.pilot1_id)) + '</td><td>' + (tr.pilot2_id ? esc(pname(tr.pilot2_id)) : '—') + '</td><td class="r">' + kmS(tr.odo_start) + '</td><td class="r">' + kmS(tr.odo_end) + '</td><td class="r">' + kmS(odoKm(tr)) + '</td><td class="r">' + (u ? units(u) : '—') + '</td>' + (PR ? '<td class="r">' + (c == null ? '—' : rup(c)) + '</td>' : '') + '</tr>';
            }).join('') + '</tbody></table>' : '';
            var body = pdfTop(logo, 'Odometer Statistics', (flt.length ? 'Filtered · ' : '') + rangeLabel(from, to) + ' (' + nd + ' day' + (nd > 1 ? 's' : '') + ')', [['Generated on', genStamp()], ['Prepared by', S.email]]) +
              (flt.length ? '<p class="m" style="margin:10px 0 0">' + esc(flt.join(' · ')) + '</p>' : '') +
              '<div class="kp"><div><span>Km run</span><b>' + (withKm ? kmS(tot.km) : '—') + '</b><i>' + withKm + ' of ' + trips.length + ' trips with both readings</i></div><div><span>Units charged</span><b>' + (tot.u ? units(tot.u) : '—') + '</b><i>kWh</i></div><div><span>kWh per km</span><b>' + eff(tot) + '</b><i>trips with km and charging</i></div><div><span>Km per kWh</span><b>' + effR(tot) + '</b><i>' + tot.nm + ' trips</i></div></div>' +
              '<div class="kp kp2"><div><span>Average km per trip</span><b>' + (tot.avg == null ? '—' : kmS(Math.round(tot.avg))) + '</b><i>one-way runs</i></div><div><span>Km not on trips</span><b>' + kmS(gapKm || 0) + '</b><i>between trips</i></div><div><span>Readings to check</span><b>' + nBad + '</b><i>trips</i></div><div><span>No readings</span><b>' + noRead + '</b><i>trips</i></div></div>' +
              (PR && tot.u ? '<div class="kp kp2"><div><span>Cost of charging</span><b>' + (tot.nc ? rup(tot.c) : '—') + '</b><i>' + (tot.np ? tot.np + ' trips not priced' : 'all charging priced') + '</i></div><div><span>Cost per km</span><b>' + (tot.rpk == null ? '—' : rate2(tot.rpk)) + '</b><i>trips with km and cost</i></div><div><span>Average price</span><b>' + (tot.cu ? rate2(tot.c / tot.cu) : '—') + '</b><i>per kWh</i></div><div><span>Km costed</span><b>' + kmS(tot.ck) + '</b><i>km</i></div></div>' : '') +
              (AM && (tot.xt || tot.xa) ? '<div class="kp kp2"><div><span>Tolls</span><b>' + rup(tot.xt) + '</b><i>on these trips</i></div><div><span>Amenities</span><b>' + rup(tot.xa) + '</b><i>on these trips</i></div><div><span>Tolls &amp; amenities</span><b>' + (tot.xpk == null ? '—' : rate2(tot.xpk)) + '</b><i>per km</i></div><div><span>Running cost</span><b>' + (tot.allpk == null ? '—' : rate2(tot.allpk)) + '</b><i>per km: charging + tolls + amenities</i></div></div>' : '') +
              '<h2>' + (by === 'day' ? 'Day by day' : by === 'week' ? 'Week by week' : 'Month by month') + '</h2>' + t(rowsHtml(periods, by === 'day' ? 'Date' : by === 'week' ? 'Week (Mon–Sun)' : 'Month', true)) +
              '<h2>By coach</h2>' + t(coachHtml) + '<h2>By route</h2>' + t(rowsHtml(byRoute, 'Route')) + '<h2>By service</h2>' + t(rowsHtml(bySvc, 'Service')) + '<h2>By pilot</h2>' + t(pilotHtml) +
              '<h2>Readings to check</h2>' + chk +
              '<div class="keep"><p class="note">Km = Odometer Reading (Trip Ending) − Odometer Reading (Trip Starting). kWh per km and km per kWh use only trips with both km and charging recorded. Km not on trips = km between a trip\'s ending reading and the same coach\'s next starting reading. For pilots, each trip counts for both Pilot 1 and Pilot 2.' + (PR ? ' Cost = units × the station\'s unit price in effect on the trip\'s travel date; ₹ per km uses trips with km and fully priced charging. Charging costs exclude GST.' : '') + (AM && (tot.xt || tot.xa) ? ' Tolls = each day\'s wallet debit shared equally among that day\'s trips; amenities = passengers × amenity budget. Running cost per km = (charging cost + tolls + amenities) ÷ km, for trips with km and fully priced charging.' : '') + '</p>' +
              pdfSign([['Prepared by', 'Command Center'], ['Checked by', 'Operations'], ['Approved by', 'Authorised signatory']]) + '</div>' + ann +
              '<footer><span>EVGO Private Limited · Odometer Statistics · ' + esc(rangeLabel(from, to)) + '</span><span>Computer-generated report</span></footer>';
            pdfOut(w, 'EVGO Odometer Statistics ' + from + ' to ' + to, body);
          });
        };
      });
    });
  }

  // ---------- Coaches & Services ----------
  function vLists(edit) {
    var ek = edit && S.admin ? edit.split('-') : [];
    var h = '<div class="row"><h2>Coaches &amp; Services</h2></div><p class="muted small" style="margin-top:-6px">' + (S.admin ? 'Command Center Executives can add coaches and services. Only admins can edit, retire, stop or delete them. Every change is kept in the history.' : S.ro ? 'View only.' : 'You can add new coaches and services. To change, stop or delete one, ask an admin.') + '</p>' +
      '<div class="grid lists"><div class="card"><h3>Coaches</h3><div class="scroll"><table><tr><th>Coach number</th><th class="r" title="No. of Seats">Seats</th><th>Mobile</th><th>Status</th><th></th></tr>' +
      S.coaches.map(function (c) {
        if (ek[0] === 'c' && +ek[1] === c.id) return '<tr><td colspan="5"><form id="ce" class="row" style="margin:0" novalidate><input id="ce-r" value="' + esc(c.reg_no) + '" aria-label="Coach number"><input id="ce-s" class="seatin" type="number" inputmode="numeric" min="1" max="200" placeholder="No. of Seats" value="' + (c.seats || '') + '" aria-label="No. of Seats"><input id="ce-m" inputmode="tel" maxlength="16" placeholder="Mobile number" value="' + esc(c.mobile || '') + '" aria-label="Coach mobile number"><button class="btn sm">Save</button><a class="linkbtn" href="#lists">Cancel</a></form><p class="err" id="ce-err"></p><div id="ce-hist"></div></td></tr>';
        return '<tr><td>' + esc(c.reg_no) + '</td><td class="r">' + (c.seats ? '<b>' + c.seats + '</b>' : '<span class="sub">—</span>') + '</td><td>' + (c.mobile ? '<a href="tel:+91' + esc(c.mobile) + '">' + esc(c.mobile) + '</a>' : '<span class="sub">—</span>') + '</td><td>' + (c.active ? '<span class="tag t-ok">In use</span>' : '<span class="tag t-grey">Retired</span>') +
          '</td><td class="r nw">' + (S.admin ? '<a class="iconbtn" href="#lists/c-' + c.id + '">Edit</a> <button class="iconbtn" data-coach="' + c.id + '" data-on="' + (c.active ? 0 : 1) + '">' + (c.active ? 'Retire' : 'Restore') + '</button> <button class="iconbtn del" data-delc="' + c.id + '">Delete</button>' : '') + '</td></tr>';
      }).join('') + '</table></div>' +
      '<form id="cf" class="row" style="margin:12px 0 0" novalidate><input id="cf-r" placeholder="AP39 WV 1147" aria-label="New coach number"><input id="cf-s" class="seatin" type="number" inputmode="numeric" min="1" max="200" placeholder="No. of Seats" aria-label="No. of Seats"><input id="cf-m" inputmode="tel" maxlength="16" placeholder="Mobile number" aria-label="Coach mobile number"><button class="btn g">Add coach</button></form><p class="err" id="cf-err"></p></div>' +
      '<div class="card"><h3>Services (route and timing)</h3><div class="scroll"><table><tr><th>Departs</th><th>Route</th><th>Service no.</th><th>Status</th><th></th></tr>' +
      S.services.map(function (v) {
        if (ek[0] === 's' && +ek[1] === v.id) return '<tr><td colspan="5"><form id="se" class="form" novalidate><div><label for="se-t">Departs</label><input id="se-t" type="time" value="' + hhmm(v.dep_time) + '"></div><div><label for="se-o">From</label><input id="se-o" value="' + esc(v.origin) + '"></div><div><label for="se-d">To</label><input id="se-d" value="' + esc(v.destination) + '"></div>' +
          '<div class="full"><label for="se-c">Service number</label><input id="se-c" value="' + esc(v.code) + '"></div><div class="full hint">Trips already entered keep their own service number, route and time. If the route itself changes, it is better to add a new service and stop this one, so past trips stay correct.</div>' +
          '<label class="full chk"><input type="checkbox" id="se-fix"> Also correct trips already entered with this service (not yet paid). Use this for spelling mistakes.</label>' +
          '<div class="full"><button class="btn sm">Save</button> <a class="linkbtn" href="#lists">Cancel</a><p class="err" id="se-err"></p></div></form><div id="se-hist"></div></td></tr>';
        return '<tr><td class="svc">' + hhmm(v.dep_time) + '</td><td>' + esc(route(v)) + '</td><td class="sub">' + esc(v.code) + '</td><td>' + (v.active ? '<span class="tag t-ok">Running</span>' : '<span class="tag t-grey">Stopped</span>') +
          '</td><td class="r">' + (S.admin ? '<a class="iconbtn" href="#lists/s-' + v.id + '">Edit</a> <button class="iconbtn" data-svc="' + v.id + '" data-on="' + (v.active ? 0 : 1) + '">' + (v.active ? 'Stop' : 'Restore') + '</button> <button class="iconbtn del" data-dels="' + v.id + '">Delete</button>' : '') + '</td></tr>';
      }).join('') + '</table></div>' +
      '<form id="vf" class="form" style="margin-top:12px" novalidate><div><label for="vf-t">Departs</label><input id="vf-t" type="time"></div><div><label for="vf-o">From</label><input id="vf-o" placeholder="Guntur"></div><div><label for="vf-d">To</label><input id="vf-d" placeholder="Hyderabad"></div>' +
      '<div class="full"><label for="vf-c">Service number</label><input id="vf-c" placeholder="EVGO-0415-GNT--HYB"></div><div class="full"><button class="btn g">Add service</button><p class="err" id="vf-err"></p></div></form></div></div>';
    main.innerHTML = h;
    main.querySelectorAll('[data-coach]').forEach(function (b) { b.onclick = function () { after(sb.from('coaches').update({ active: b.dataset.on === '1' }).eq('id', +b.dataset.coach).select(), 'Coach updated'); }; });
    main.querySelectorAll('[data-svc]').forEach(function (b) { b.onclick = function () { after(sb.from('services').update({ active: b.dataset.on === '1' }).eq('id', +b.dataset.svc).select(), 'Service updated'); }; });
    // Delete: only when no trip uses it; otherwise suggest Retire / Stop. Asks to confirm first.
    function delBtn(b, table, col, id, name, alt) {
      if (b.dataset.sure !== '1') {
        b.disabled = true;
        q(sb.from('trips').select('id').eq(col, id).limit(1)).then(function (r) {
          b.disabled = false;
          if (r.length) { toast(name + ' is used in past trips, so it can\'t be deleted. Use ' + alt + ' instead.', true); return; }
          b.dataset.sure = '1'; b.textContent = 'Sure? Tap to delete'; b.classList.add('sure');
          setTimeout(function () { if (b.isConnected && b.dataset.sure === '1') { b.dataset.sure = ''; b.textContent = 'Delete'; b.classList.remove('sure'); } }, 5000);
        }).catch(function (e) { b.disabled = false; toast(friendly(e), true); });
        return;
      }
      b.disabled = true;
      q(sb.from(table).delete().eq('id', id).select()).then(function (r) {
        if (!r || !r.length) throw new Error('permission denied');
        return loadRef();
      }).then(function () { toast(name + ' deleted'); route_(); })
        .catch(function (e) { b.disabled = false; toast(/foreign key|violates/i.test(e.message || '') ? name + ' is used in past trips, so it can\'t be deleted. Use ' + alt + ' instead.' : friendly(e), true); });
    }
    main.querySelectorAll('[data-delc]').forEach(function (b) { b.onclick = function () { var c = C(+b.dataset.delc); delBtn(b, 'coaches', 'coach_id', c.id, 'Coach ' + c.reg_no, 'Retire'); }; });
    main.querySelectorAll('[data-dels]').forEach(function (b) { b.onclick = function () { var v = V(+b.dataset.dels); delBtn(b, 'services', 'service_id', v.id, 'Service ' + v.code, 'Stop'); }; });
    function dupMsg(id) { return function (e) { $(id).textContent = /duplicate|unique/i.test(e.message || '') ? 'That number already exists.' : friendly(e); }; }
    // Coach mobile: optional, 10 digits (a leading +91 / 91 / 0 is removed).
    function mob(v) { var d = String(v || '').replace(/\D/g, '').replace(/^(91|0)(\d{10})$/, '$2'); return d === '' ? '' : /^[6-9]\d{9}$/.test(d) ? d : null; }
    function seatsV(v) { v = String(v || '').trim(); if (v === '') return ''; var n = Number(v); return n >= 1 && n <= 200 && n % 1 === 0 ? n : null; }
    function mobErr(id) { return function (e) { if (/seats/i.test(e.message || '') && /column|schema/i.test(e.message || '')) { $(id).textContent = 'To save No. of Seats, the admin needs to run the latest pilots.sql in Supabase first.'; return; } if (/mobile/i.test(e.message || '') && /column|schema/i.test(e.message || '')) $(id).textContent = 'To save mobile numbers, the admin needs to run the latest pilots.sql in Supabase first.'; else dupMsg(id)(e); }; }
    $('cf').addEventListener('submit', function (e) {
      e.preventDefault(); var r = $('cf-r').value.trim().toUpperCase().replace(/\s+/g, ' '), m = mob($('cf-m').value);
      if (r.length < 4) { $('cf-err').textContent = 'Enter the coach registration number.'; return; }
      if (m === null) { $('cf-err').textContent = 'Enter a 10-digit mobile number, or leave it empty.'; return; }
      var st = seatsV($('cf-s').value); if (st === null) { $('cf-err').textContent = 'No. of Seats must be a whole number from 1 to 200, or leave it empty.'; return; }
      var row = { reg_no: r }; if (m) row.mobile = m; if (st) row.seats = st;
      q(sb.from('coaches').insert(row).select()).then(loadRef).then(function () { toast('Coach added'); route_(); }).catch(mobErr('cf-err'));
    });
    $('vf').addEventListener('submit', function (e) {
      e.preventDefault(); var row = { dep_time: $('vf-t').value, origin: $('vf-o').value.trim(), destination: $('vf-d').value.trim(), code: $('vf-c').value.trim().toUpperCase() };
      if (!row.dep_time || !row.origin || !row.destination || !row.code) { $('vf-err').textContent = 'Fill in departure time, from, to and service number.'; return; }
      q(sb.from('services').insert(row).select()).then(loadRef).then(function () { toast('Service added'); route_(); }).catch(dupMsg('vf-err'));
    });
    if ($('ce')) { history('coaches', +ek[1], $('ce-hist')); $('ce-r').focus();
      $('ce').addEventListener('submit', function (e) {
        e.preventDefault(); var r = $('ce-r').value.trim().toUpperCase().replace(/\s+/g, ' '), m = mob($('ce-m').value), old = C(+ek[1]) || {};
        if (r.length < 4) { $('ce-err').textContent = 'Enter the coach registration number.'; return; }
        if (m === null) { $('ce-err').textContent = 'Enter a 10-digit mobile number, or leave it empty.'; return; }
        var st = seatsV($('ce-s').value); if (st === null) { $('ce-err').textContent = 'No. of Seats must be a whole number from 1 to 200, or leave it empty.'; return; }
        var row = { reg_no: r }; if (m || old.mobile) row.mobile = m || null; if (st || old.seats) row.seats = st || null;
        q(sb.from('coaches').update(row).eq('id', +ek[1]).select()).then(loadRef).then(function () { toast('Coach saved'); location.hash = '#lists'; }).catch(mobErr('ce-err'));
      }); }
    if ($('se')) { history('services', +ek[1], $('se-hist'));
      $('se').addEventListener('submit', function (e) {
        e.preventDefault(); var row = { dep_time: $('se-t').value, origin: $('se-o').value.trim(), destination: $('se-d').value.trim(), code: $('se-c').value.trim().toUpperCase() };
        if (!row.dep_time || !row.origin || !row.destination || !row.code) { $('se-err').textContent = 'Fill in departure time, from, to and service number.'; return; }
        var sid = +ek[1], fix = $('se-fix').checked, fixed = 0;
        q(sb.from('services').update(row).eq('id', sid).select()).then(function () {
          if (!fix) return;
          return Promise.all([qAll(function () { return sb.from('trips').select('id').eq('service_id', sid).order('id'); }), q(sb.from('pay_items').select('trip_id')).catch(noItems)]).then(function (r) {
            var paid = {}; r[1].forEach(function (i) { if (i.trip_id) paid[i.trip_id] = 1; });
            return r[0].filter(function (t) { return !paid[t.id]; }).reduce(function (pr, t) {
              return pr.then(function () { return q(sb.from('trips').update({ service_code: row.code, origin: row.origin, destination: row.destination, dep_time: row.dep_time }).eq('id', t.id).select()).then(function () { fixed++; }); });
            }, Promise.resolve());
          });
        }).then(loadRef).then(function () { toast(fix ? 'Service saved · ' + fixed + ' trip' + (fixed === 1 ? '' : 's') + ' corrected' : 'Service saved'); location.hash = '#lists'; }).catch(dupMsg('se-err'));
      }); }
  }

  // ---------- Payments ----------
  function vPay() {
    // Works out what each pilot earned for the chosen dates. No approval or payment step: this is a record of activity and amounts.
    var wk = S.payMode === 'week', mode = wk ? 'week' : 'month', from = S.pay.from, to = S.pay.to;
    var nd = Math.round((parse(to) - parse(from)) / 864e5) + 1;
    return fresh(Promise.all([loadTrips(from, to), loadAdj(from, to)])).then(function (r) {
      var trips = sortTrips(r[0]), adj = r[1], rows = payModel(trips, adj, [], mode);
      var payDate = payDateFor(mode, to);
      var done = trips.filter(function (t) { return t.status === 'completed'; }).length;
      var tot = function (f) { return rows.reduce(function (s, x) { return s + Number(f(x)); }, 0); };
      var dw = payDayModel(trips, rows);
      var h = '<div class="row"><h2>Payments</h2><span class="sp"></span>' + rangeBar('pm', from, to) + '</div>' +
        '<div class="row"><select id="pm-mode" aria-label="Weekly or monthly"><option value="week"' + (wk ? ' selected' : '') + '>Weekly pay</option><option value="month"' + (!wk ? ' selected' : '') + '>Monthly pay</option></select><span class="sp"></span>' +
        '<button class="btn g" id="pm-dl"' + (rows.length ? '' : ' disabled title="No trips in these dates"') + '>Download Excel</button><button class="btn" id="pm-pdf"' + (rows.length ? '' : ' disabled title="No trips in these dates"') + '>Download PDF</button>' + '</div>' +
        '<p class="muted small" style="margin-top:-6px"><b>' + esc(rangeLabel(from, to)) + '</b> (' + nd + ' day' + (nd > 1 ? 's' : '') + '). Pick any From and To dates, and Weekly or Monthly to use each pilot\'s ' + (wk ? 'weekly' : 'monthly') + ' per-trip amount. Pay date: <b>' + esc(fmt(payDate, true, true)) + '</b>.</p>' +
        '<div class="grid k4">' + kpi(inr(tot(function (x) { return x.net; })), 'Total amount') + kpi(tot(function (x) { return x.trips.length; }), 'Pilot trips') + kpi(done, 'Trips done') + kpi(rows.length, 'Pilots who worked') + '</div>';
      if (nd <= 31) {
        // Days with no trips are left out when more than a week is shown, so the worked days are visible without scrolling.
        var wdays = [], hasT = {}; rows.forEach(function (x) { x.trips.forEach(function (y) { hasT[y.t.travel_date] = 1; }); });
        for (var i = 0; i < nd; i++) { var dd = addDays(from, i); if (nd <= 7 || hasT[dd]) wdays.push(dd); }
        var hid = nd - wdays.length;
        h += '<div class="card scroll"><h3>Who worked which day</h3><p class="sub" style="margin-top:-4px"><span class="seat s1">1</span>Pilot 1 <span class="seat s2" style="margin-left:10px">2</span>Pilot 2' + (hid ? ' &nbsp;·&nbsp; Showing the ' + wdays.length + ' day' + (wdays.length === 1 ? '' : 's') + ' with trips (' + hid + ' day' + (hid === 1 ? '' : 's') + ' without trips hidden)' : '') + '</p><table><tr><th>Pilot</th>';
        wdays.forEach(function (d) { h += '<th class="c">' + esc(fmt(d, true)) + '</th>'; });
        h += '<th class="r">Trips</th></tr>' + rows.map(function (x) {
          var s = '<tr><td>' + esc(x.pilot.full_name) + '</td>';
          for (var i = 0; i < wdays.length; i++) { var d = wdays[i]; s += '<td class="c">' + x.trips.filter(function (y) { return y.t.travel_date === d; }).map(function (y) { return '<span class="seat s' + y.seat + '" title="' + esc(tripLabel(y.t)) + '">' + y.seat + '</span>'; }).join('') + '</td>'; }
          return s + '<td class="r"><b>' + x.trips.length + '</b></td></tr>';
        }).join('') + '</table>' + (rows.length ? '' : '<p class="empty">No trips in these dates.</p>') + '</div>';
      }
      h += '<div class="card scroll"><h3>Amounts · ' + (wk ? 'weekly' : 'monthly') + ' per-trip rates</h3>';
      if (!rows.length) h += '<p class="empty">No trips in these dates.</p>';
      else h += '<table><tr><th>Pilot</th><th>Mobile</th><th class="r">Trips</th><th class="r">Per trip</th><th class="r">Trip pay</th><th class="r">Bonus / deduction</th><th class="r">Net</th></tr>' +
        rows.map(function (x) {
          return '<tr><td>' + esc(x.pilot.full_name) + '</td><td>' + esc(x.pilot.phone || '—') + '</td><td class="r">' + x.trips.length + '</td><td class="r">' + inr(x.rate) + '</td><td class="r">' + inr(x.amount) +
            '</td><td class="r' + (x.adjTotal < 0 ? ' minus' : '') + '">' + (x.adjTotal ? inr(x.adjTotal) : '—') + '</td><td class="r"><b>' + inr(x.net) + '</b></td></tr>';
        }).join('') +
        '<tr class="total"><td>Total</td><td></td><td class="r">' + tot(function (x) { return x.trips.length; }) + '</td><td></td><td class="r">' + inr(tot(function (x) { return x.amount; })) + '</td><td class="r">' + inr(tot(function (x) { return x.adjTotal; })) + '</td><td class="r">' + inr(tot(function (x) { return x.net; })) + '</td></tr></table>' +
        '';
      h += '</div>';
      h += '<div class="card noprint"><h3>Bonuses and deductions</h3><p class="sub" style="margin-top:-4px">For advances, fines or bonuses. A minus amount is deducted. It counts in any dates that include it.</p>' +
        (adj.length ? '<div class="scroll"><table><tr><th>Date</th><th>Pilot</th><th>Reason</th><th class="r">Amount</th><th></th></tr>' + adj.map(function (a) {
          return '<tr><td>' + esc(fmt(a.on_date, true)) + '</td><td>' + esc(pname(a.pilot_id)) + '</td><td>' + esc(a.reason) + '</td><td class="r' + (a.amount < 0 ? ' minus' : '') + '">' + inr(a.amount) + '</td><td><button class="iconbtn" data-deladj="' + a.id + '">Remove</button></td></tr>';
        }).join('') + '</table></div>' : '') +
        '<form id="af" class="form" style="margin-top:12px" novalidate><div><label for="a-p">Pilot</label><select id="a-p">' + opts(S.pilots.filter(function (p) { return p.active; }), '', function (p) { return p.full_name; }, 'Choose pilot') + '</select></div>' +
        '<div><label for="a-d">Date</label><input id="a-d" type="date" value="' + (today() >= from && today() <= to ? today() : to) + '" min="' + from + '" max="' + to + '"></div>' +
        '<div><label for="a-amt">Amount (₹, minus to deduct)</label><input id="a-amt" inputmode="decimal" placeholder="-500"></div>' +
        '<div class="full"><label for="a-r">Reason</label><input id="a-r" maxlength="120" placeholder="Advance recovered"></div>' +
        '<div class="full"><button class="btn g">Add</button><p class="err" id="a-err"></p></div></form></div>';
      if (dw.trips.length) h += '<div class="card scroll"><h3>Day-wise, service-wise, coach-wise</h3><p class="sub" style="margin-top:-4px">One line for each trip in these dates: service, coach, Pilot 1 and Pilot 2, with each pilot\'s ' + (wk ? 'weekly' : 'monthly') + ' per-trip amount and a total for each day.</p>' + payDayHtml(dw, true) + '</div>';
      main.innerHTML = h;
      $('pm-mode').onchange = function (e) { S.payMode = e.target.value; route_(); };
      bindRange('pm', function (f, t) { S.pay = { from: f, to: t }; });
      if ($('pm-dl')) $('pm-dl').onclick = function () {
        var out = [['Pilot', 'Mobile', 'Trips', 'Per trip', 'Trip pay', 'Bonus / deduction', 'Net', 'From', 'To', 'Weekly or monthly', 'Pay date']];
        rows.forEach(function (x) { out.push([x.pilot.full_name, x.pilot.phone || '', x.trips.length, x.rate, x.amount, x.adjTotal, x.net, from, to, wk ? 'Weekly' : 'Monthly', payDate]); });
        if (dw.trips.length) {
          out.push([], ['Day-wise, service-wise, coach-wise · ' + (wk ? 'weekly' : 'monthly') + ' per-trip amounts'], ['Date', 'Departs', 'Service no.', 'Route', 'Coach', 'Pilot 1', 'Pilot 1 amount', 'Pilot 2', 'Pilot 2 amount', 'Trip total']);
          dw.days.forEach(function (g) {
            g.l.forEach(function (y) { var t = y.t; out.push([t.travel_date, hhmm(depOf(t)), tripCode(t), tripRoute(t), (C(t.coach_id) || {}).reg_no || '', y.p1 ? y.p1.full_name : '', y.p1 ? y.a1 : '', y.p2 ? y.p2.full_name : '', y.p2 ? y.a2 : '', y.a1 + y.a2]); });
            out.push(['Day total', '', g.l.length + ' trip' + (g.l.length > 1 ? 's' : ''), '', '', '', g.a1, '', g.a2, g.a1 + g.a2]);
          });
          out.push(['Total', '', dw.trips.length + ' trips', dw.days.length + ' day' + (dw.days.length > 1 ? 's' : ''), '', '', dw.a1, '', dw.a2, dw.a1 + dw.a2]);
        }
        csv('EVGO-pilot-pay-' + mode + '-' + from + '-to-' + to + '.csv', out);
      };
      if ($('pm-pdf')) $('pm-pdf').onclick = function () { payPdf({ mode: mode, from: from, to: to, payDate: payDate, rows: rows, trips: done, dw: dw }); };
      main.querySelectorAll('[data-deladj]').forEach(function (b) {
        b.onclick = function () { q(sb.from('pilot_adjustments').delete().eq('id', +b.dataset.deladj).select()).then(function () { toast('Removed'); route_(); }).catch(function (e) { toast(friendly(e), true); }); };
      });
      $('af').addEventListener('submit', function (e) {
        e.preventDefault();
        var amt = Number(String($('a-amt').value).replace(/[₹,\s]/g, '').replace('−', '-'));
        var row = { pilot_id: +$('a-p').value || null, on_date: $('a-d').value, amount: amt, reason: $('a-r').value.trim() };
        if (!row.pilot_id || !row.on_date || !amt || !row.reason) { $('a-err').textContent = 'Please choose a pilot and fill in date, amount and reason.'; return; }
        q(sb.from('pilot_adjustments').insert(row).select()).then(function () { toast('Added'); route_(); }).catch(function (er) { $('a-err').textContent = friendly(er); });
      });
    });
  }


  // ---------- Reschedule ----------
  // Reads the Trip Register only (never writes). Works out where each coach is, its next session,
  // and, when a coach can't do its next trip, which sessions to cancel and when all sessions run again.
  var RS_RUN = 8 * 36e5, RS_REST = 5 * 36e5; // run 8 h, rest and charge 5 h
  function rsMs(d, t) { var p = d.split('-'), h = String(t || '00:00').split(':'); return new Date(+p[0], +p[1] - 1, +p[2], +h[0], +h[1]).getTime(); }
  function rsDate(ms) { var d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function rsHm(ms) { var d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function rsWhen(ms) { return fmt(rsDate(ms), true) + ', ' + rsHm(ms); }
  function rsCity(x) { return String(x || '').trim().toLowerCase(); }
  function rsSlotLabel(sl) { return fmt(sl.date, true) + ' ' + hhmm(sl.svc.dep_time) + ' · ' + route(sl.svc); }
  function rsLoad() {
    var t0 = today();
    return loadTrips(addDays(t0, -7), addDays(t0, 10)).then(function (trips) {
      var now = Date.now(), list = trips.filter(function (t) { return t.status !== 'cancelled'; }).map(function (t) {
        var v = V(t.service_id) || {};
        return { t: t, ms: rsMs(t.travel_date, depOf(t)), from: t.origin || v.origin, to: t.destination || v.destination, code: tripCode(t) };
      }).sort(function (a, b) { return a.ms - b.ms; });
      var rec = {}; list.forEach(function (x) { var k = x.t.travel_date + '|' + x.t.service_id; if (!rec[k]) rec[k] = x; });
      var svcs = S.services.filter(function (v) { return v.active; }).sort(function (a, b) { return a.dep_time < b.dep_time ? -1 : a.dep_time > b.dep_time ? 1 : a.origin < b.origin ? -1 : 1; });
      var slots = [];
      for (var i = -1; i <= 10; i++) { var d = addDays(t0, i); svcs.forEach(function (v) { slots.push({ key: d + '|' + v.id, date: d, svc: v, ms: rsMs(d, v.dep_time), rec: rec[d + '|' + v.id] || null }); }); }
      slots.sort(function (a, b) { return a.ms - b.ms || (a.svc.origin < b.svc.origin ? -1 : 1); });
      var coaches = S.coaches.filter(function (c) { return c.active; }).map(function (c) {
        var last = null; list.forEach(function (x) { if (x.t.coach_id === c.id && x.ms <= now) last = x; });
        var st = { c: c, last: last };
        if (last) { st.loc = last.to; st.arr = last.ms + RS_RUN; st.free = last.ms + RS_RUN + RS_REST; st.moving = now < st.arr; }
        return st;
      });
      return { now: now, slots: slots, coaches: coaches, svcs: svcs, t0: t0 };
    });
  }
  // Fills each future session with a coach: the one at that city that has rested longest. Recorded trips are kept as they are.
  function rsPlan(D, over) {
    var st = {}, asg = {};
    D.coaches.forEach(function (x) { if (x.last) st[x.c.id] = { loc: rsCity(x.loc), free: x.free }; });
    if (over) st[over.id] = { loc: rsCity(over.loc), free: over.free };
    D.slots.forEach(function (sl) {
      if (sl.ms <= D.now) return;
      if (sl.rec) { var cid = sl.rec.t.coach_id; asg[sl.key] = cid; if (st[cid]) { st[cid].loc = rsCity(sl.rec.to); st[cid].free = sl.ms + RS_RUN + RS_REST; } return; }
      var best = null;
      Object.keys(st).forEach(function (id) { var x = st[id]; if (x.loc === rsCity(sl.svc.origin) && x.free <= sl.ms && (!best || x.free < st[best].free)) best = id; });
      if (best) { asg[sl.key] = +best; st[best].loc = rsCity(sl.svc.destination); st[best].free = sl.ms + RS_RUN + RS_REST; } else asg[sl.key] = null;
    });
    return asg;
  }
  // Coach X can't run its next trip. Option A keeps everyone else as planned and cancels X's sessions until X can rejoin its own.
  // Option B re-plans everything. The one with fewer cancellations wins (A on a tie, so fewer people are disturbed).
  function rsBreak(D, base, cid, ready, loc) {
    var mine = D.slots.filter(function (sl) { return sl.ms > D.now && base[sl.key] === cid; });
    var a = Object.assign({}, base), joined = null, ok = true;
    mine.forEach(function (sl) {
      if (joined) return;
      if (rsCity(sl.svc.origin) === rsCity(loc) && ready <= sl.ms && !sl.rec) joined = sl; else if (!sl.rec) a[sl.key] = null;
    });
    var b = rsPlan(D, { id: cid, loc: loc, free: ready });
    function lost(p) { return D.slots.filter(function (sl) { return sl.ms > D.now && base[sl.key] && !p[sl.key]; }); }
    function moved(p) { return D.slots.filter(function (sl) { return sl.ms > D.now && base[sl.key] && p[sl.key] && p[sl.key] !== base[sl.key]; }); }
    var la = lost(a), lb = lost(b), useB = lb.length < la.length;
    var plan = useB ? b : a, cx = useB ? lb : la, mv = useB ? moved(b) : [];
    if (useB) { joined = D.slots.filter(function (sl) { return sl.ms > D.now && b[sl.key] === cid; })[0] || null; }
    var lastCx = cx.length ? cx[cx.length - 1] : null;
    var full = lastCx ? D.slots.filter(function (sl) { return sl.ms > lastCx.ms; })[0] : null;
    return { plan: plan, cancel: cx, moved: mv, joined: joined, full: full, next: mine[0] || null, swapped: useB };
  }
  function rsBoard(D, plan, base, opt) {
    // Coach numbers are shortened to the last part (e.g. 1127) when all coaches share the same start (e.g. AP39 WV).
    var regs = S.coaches.map(function (c) { return c.reg_no; }), pre = regs.length ? regs[0].replace(/\S+$/, '') : '';
    var same = pre && regs.every(function (r) { return r.indexOf(pre) === 0; });
    function nm(id) { var r = (C(id) || {}).reg_no || '?'; return same ? r.slice(pre.length) : r; }
    var days = []; for (var i = -1; i <= 7; i++) days.push(addDays(D.t0, i));
    var h = '<div class="scroll"><table class="rsb"><tr><th>Departs</th><th>Route</th>' + days.map(function (d) {
      return '<th>' + esc(fmt(d, true)) + '<div class="src ' + (d < D.t0 ? 'r">Trip Register' : d === D.t0 ? 'm">Today' : 'p">Planned') + '</div></th>';
    }).join('') + '</tr>';
    D.svcs.forEach(function (v) {
      h += '<tr><td class="svc">' + hhmm(v.dep_time) + '</td><td>' + esc(route(v)) + '</td>';
      days.forEach(function (d) {
        var sl = D.slots.filter(function (x) { return x.key === d + '|' + v.id; })[0], cls = '', in_ = '';
        if (!sl) { h += '<td></td>'; return; }
        if (sl.rec) in_ = '<span class="cbg">' + esc(nm(sl.rec.t.coach_id)) + '</span>';
        else if (sl.ms <= D.now) in_ = '<span class="sub">not entered</span>';
        else {
          var c = plan[sl.key], o = base && base[sl.key];
          cls = 'pl';
          if (c) in_ = '<span class="cbg dash">' + esc(nm(c)) + '</span>' + (base && o && o !== c ? '<i>was ' + esc(nm(o)) + '</i>' : '');
          else in_ = '<span class="cbg off">' + (base && o ? 'Cancel' : 'No coach') + '</span>';
          if (base && o && !c) cls += ' cx'; else if (base && o && c && o !== c) cls += ' chg';
          if (opt && opt.sel === sl.key) cls += ' sel';
        }
        h += '<td class="' + cls + '">' + in_ + '</td>';
      });
      h += '</tr>';
    });
    return h + '</table></div><p class="sub" style="margin:8px 0 0"><span class="cbg">' + esc(nm(S.coaches[0] && S.coaches[0].id)) + '</span> from the Trip Register &nbsp; <span class="cbg dash">' + esc(nm(S.coaches[0] && S.coaches[0].id)) + '</span> planned by the portal (run 8 h, rest and charge 5 h)' + (same ? ' · coach numbers shown without ' + esc(pre.trim()) : '') + '</p>';
  }
  function vResched(sub) {
    return fresh(rsLoad()).then(function (D) {
      var base = rsPlan(D), R = S.rs && S.rs.d0 === D.t0 ? S.rs : null;
      var tabs = '<div class="chips" style="margin-bottom:14px"><a class="chip' + (sub !== 'plan' ? ' on' : '') + '" href="#resched">Coach status</a><a class="chip' + (sub === 'plan' ? ' on' : '') + '" href="#resched/plan">Reschedule plan</a></div>';
      var h = '<div class="row"><h2>Reschedule</h2></div><p class="muted small" style="margin-top:-6px">Read from the Trip Register only. Nothing in the Trip Register is changed. Rules: run 8 hours, then 5 hours rest and charging before the next trip.</p>' + tabs;
      function nextOf(cid) { return D.slots.filter(function (sl) { return sl.ms > D.now && base[sl.key] === cid; })[0] || null; }
      if (sub !== 'plan') {
        h += '<div class="card"><h3>Coach status · ' + esc(rsWhen(D.now)) + '</h3><div class="scroll"><table class="rsst"><tr><th>Coach</th><th>Now</th><th>Last trip (Trip Register)</th><th>Next trip</th><th></th></tr>' +
          D.coaches.map(function (x) {
            var c = x.c, nx = x.last ? nextOf(c.id) : null;
            var now = !x.last ? '<span class="tag t-grey">No trip in the last 7 days</span>' : x.moving ? '<b>On the way to ' + esc(x.loc) + '</b><div class="sub">reaches about ' + rsHm(x.arr) + '</div>' : '<b>At ' + esc(x.loc) + '</b><div class="sub">since ' + esc(rsWhen(x.arr)) + (x.free > D.now ? ' · ready ' + rsHm(x.free) : '') + '</div>';
            var last = x.last ? esc(fmt(x.last.t.travel_date, true)) + ' ' + hhmm(depOf(x.last.t)) + ' · ' + esc(x.last.from + ' → ' + x.last.to) + '<div class="sub">' + esc(x.last.code) + '</div>' : '—';
            var nxt = nx ? '<b>' + esc(rsSlotLabel(nx)) + '</b><div class="sub">' + esc(nx.svc.code) + '</div>' : (x.last ? '<span class="sub">No session found</span>' : '—');
            var open = R && R.cid === c.id && R.editing;
            var row = '<tr' + (open ? ' class="rsopen"' : '') + '><td><b>' + esc(c.reg_no) + '</b>' + (c.mobile ? '<div class="sub"><a href="tel:+91' + esc(c.mobile) + '">' + esc(c.mobile) + '</a></div>' : '') + '</td><td>' + now + '</td><td>' + last + '</td><td>' + nxt + '</td><td class="r">' +
              (nx ? '<button type="button" class="iconbtn del" data-cant="' + c.id + '">Can\'t do next trip</button>' : '') + '</td></tr>';
            if (open) {
              var defR = Math.max(D.now, nx.ms) + 6 * 36e5, dv = rsDate(defR) + 'T' + rsHm(defR);
              var cities = {}; D.svcs.forEach(function (v) { cities[v.origin] = 1; cities[v.destination] = 1; });
              var here = x.loc || nx.svc.origin;
              row += '<tr class="rsopen"><td colspan="5"><div class="rsbox"><b>' + esc(c.reg_no) + ' can\'t do ' + esc(rsSlotLabel(nx)) + '</b><div class="form" style="margin-top:10px">' +
                '<div><label for="rs-ready">Ready again by</label><input id="rs-ready" type="datetime-local" value="' + dv + '"></div>' +
                '<div><label for="rs-loc">Ready at</label><select id="rs-loc">' + Object.keys(cities).map(function (k) { return '<option' + (rsCity(k) === rsCity(here) ? ' selected' : '') + '>' + esc(k) + '</option>'; }).join('') + '</select></div>' +
                '<div class="full"><label for="rs-why">Reason (optional, for the shared message)</label><input id="rs-why" maxlength="120" placeholder="e.g. tyre puncture"></div></div>' +
                '<p style="margin:12px 0 0"><button type="button" class="btn" id="rs-go">Show reschedule plan</button> <button type="button" class="btn g" id="rs-x">Cancel</button></p><p class="err" id="rs-err"></p></div></td></tr>';
            }
            return row;
          }).join('') + '</table></div></div>' +
          '<div class="card"><h3>Planned sessions</h3>' + rsBoard(D, base) + '</div>';
        main.innerHTML = h;
        main.querySelectorAll('[data-cant]').forEach(function (b) { b.onclick = function () { S.rs = { d0: D.t0, cid: +b.dataset.cant, editing: true }; vResched(); }; });
        if ($('rs-x')) $('rs-x').onclick = function () { S.rs = null; vResched(); };
        if ($('rs-go')) $('rs-go').onclick = function () {
          var v = $('rs-ready').value; if (!v) { $('rs-err').textContent = 'Enter when the coach will be ready again.'; return; }
          var p = v.split('T'), ready = rsMs(p[0], p[1]);
          S.rs = { d0: D.t0, cid: R.cid, ready: ready, loc: $('rs-loc').value, why: $('rs-why').value.trim() };
          location.hash = '#resched/plan';
        };
        return;
      }
      if (!R || R.editing) {
        h += '<div class="card"><p class="empty">No coach marked yet. Go to <a href="#resched">Coach status</a> and tap "Can\'t do next trip" on the coach that can\'t run.</p></div><div class="card"><h3>Planned sessions</h3>' + rsBoard(D, base) + '</div>';
        main.innerHTML = h; return;
      }
      var X = C(R.cid) || {}, out = rsBreak(D, base, R.cid, R.ready, R.loc), nx = out.next;
      if (!nx) { main.innerHTML = h + '<div class="card"><p class="empty">' + esc(X.reg_no) + ' has no upcoming session to reschedule.</p></div>'; return; }
      var others = D.coaches.filter(function (x) { return x.c.id !== R.cid; }).map(function (x) { return x.c.reg_no; });
      var items = [];
      out.cancel.forEach(function (sl, i) {
        var why = i === 0 && sl.key === nx.key ? esc(X.reg_no) + ' can\'t run, and no other coach at ' + esc(sl.svc.origin) + ' is free and rested in time.' :
          base[sl.key] === R.cid ? 'Knock-on: this was ' + esc(X.reg_no) + '\'s session, but it is not at ' + esc(sl.svc.origin) + ' or not ready in time, and no other coach is free there.' : 'No coach is free at ' + esc(sl.svc.origin) + ' in time.';
        items.push('<li><b>' + esc(rsSlotLabel(sl)) + '</b> <span class="tag t-bad">Cancel</span><div class="sub">' + esc(sl.svc.code) + ' · ' + why + '</div></li>');
      });
      out.moved.forEach(function (sl) { items.push('<li><b>' + esc(rsSlotLabel(sl)) + '</b> <span class="tag t-warn">' + esc((C(out.plan[sl.key]) || {}).reg_no) + ' instead of ' + esc((C(base[sl.key]) || {}).reg_no) + '</span></li>'); });
      if (out.joined && out.joined.key === nx.key) items = ['<li><b>' + esc(X.reg_no) + '</b> is ready by ' + esc(rsWhen(R.ready)) + ' at ' + esc(R.loc) + ', in time for its next trip. <span class="tag t-ok">No change needed</span></li>'];
      else items.push(out.joined ? '<li><b>' + esc(X.reg_no) + '</b> is ready by ' + esc(rsWhen(R.ready)) + ' at ' + esc(R.loc) + ' and rejoins with <b>' + esc(rsSlotLabel(out.joined)) + '</b>. <span class="tag t-ok">Back in rotation</span></li>' : '<li><b>' + esc(X.reg_no) + '</b> does not rejoin within the days shown. Check the ready time and place.</li>');
      if (!out.swapped) items.push('<li>' + esc(others.join(', ')) + ' keep their planned sessions. Nothing changes for them.</li>');
      h += '<div class="card rsflag"><h3>Can\'t do next trip</h3><div class="scroll"><table><tr><th>Coach</th><th>Next trip (cannot run)</th><th>Ready again</th><th></th></tr><tr><td><b>' + esc(X.reg_no) + '</b></td><td><b>' + esc(rsSlotLabel(nx)) + '</b><div class="sub">' + esc(nx.svc.code) + '</div></td><td>' + esc(rsWhen(R.ready)) + ' · ' + esc(R.loc) + (R.why ? '<div class="sub">' + esc(R.why) + '</div>' : '') + '</td><td class="r"><a class="iconbtn" href="#resched" id="rs-edit">Change</a></td></tr></table></div></div>' +
        '<div class="grid k3">' + kpi(out.cancel.length, 'Sessions to cancel') + kpi(out.moved.length, 'Other coaches changed') + kpi(out.full ? esc(fmt(out.full.date, true) + ', ' + hhmm(out.full.svc.dep_time)) : (out.cancel.length ? '—' : 'No gap'), 'All sessions run again from') + '</div>' +
        '<div class="card"><h3>What changes</h3><ol class="rsl">' + items.join('') + '</ol></div>' +
        '<div class="card"><h3>New plan</h3>' + rsBoard(D, out.plan, base, {}) +
        '<div class="row" style="margin-top:14px"><button class="btn" id="rs-wa">Share on WhatsApp</button><button class="btn g" id="rs-pdf">Download PDF</button><span class="sp"></span><button class="btn g" id="rs-clear">Clear</button></div></div>';
      main.innerHTML = h;
      $('rs-edit').onclick = function (e) { e.preventDefault(); S.rs = { d0: D.t0, cid: R.cid, editing: true }; location.hash = '#resched'; };
      $('rs-clear').onclick = function () { S.rs = null; location.hash = '#resched'; };
      var txt = 'EVGO reschedule (' + rsWhen(D.now) + ')\n' + X.reg_no + ' can\'t do ' + rsSlotLabel(nx) + ' (' + nx.svc.code + ')' + (R.why ? ' – ' + R.why : '') + '.\n' +
        (out.cancel.length ? 'Cancel:\n' + out.cancel.map(function (sl) { return '• ' + rsSlotLabel(sl) + ' (' + sl.svc.code + ')'; }).join('\n') + '\n' : 'No sessions need to be cancelled.\n') +
        (out.moved.length ? 'Coach changes:\n' + out.moved.map(function (sl) { return '• ' + rsSlotLabel(sl) + ': ' + (C(out.plan[sl.key]) || {}).reg_no + ' instead of ' + (C(base[sl.key]) || {}).reg_no; }).join('\n') + '\n' : '') +
        (out.joined ? X.reg_no + ' rejoins: ' + rsSlotLabel(out.joined) + '.\n' : '') + (out.full ? 'All sessions run again from ' + fmt(out.full.date, true) + ', ' + hhmm(out.full.svc.dep_time) + '.' : '');
      $('rs-wa').onclick = function () { window.open('https://wa.me/?text=' + encodeURIComponent(txt), '_blank'); };
      $('rs-pdf').onclick = function () {
        openPdf(function (w, logo) {
          var body = pdfTop(logo, 'Reschedule Plan', X.reg_no + ' can\'t do ' + rsSlotLabel(nx), [['Generated on', genStamp()], ['Prepared by', S.email]]) +
            '<div class="kp"><div><span>Sessions to cancel</span><b>' + out.cancel.length + '</b><i>' + (out.swapped ? 're-planned' : 'others unchanged') + '</i></div><div><span>Coach ready</span><b style="font-size:13px">' + esc(rsWhen(R.ready)) + '</b><i>at ' + esc(R.loc) + '</i></div><div><span>Rejoins</span><b style="font-size:13px">' + (out.joined ? esc(fmt(out.joined.date, true) + ' ' + hhmm(out.joined.svc.dep_time)) : '—') + '</b><i>' + (out.joined ? esc(route(out.joined.svc)) : '') + '</i></div><div><span>All sessions from</span><b style="font-size:13px">' + (out.full ? esc(fmt(out.full.date, true) + ' ' + hhmm(out.full.svc.dep_time)) : '—') + '</b><i>back to normal</i></div></div>' +
            '<h2>Sessions to cancel</h2>' + (out.cancel.length ? '<table class="t"><tr><th>Session</th><th>Service no.</th><th>Planned coach</th></tr>' + out.cancel.map(function (sl) { return '<tr><td>' + esc(rsSlotLabel(sl)) + '</td><td>' + esc(sl.svc.code) + '</td><td>' + esc((C(base[sl.key]) || {}).reg_no || '') + '</td></tr>'; }).join('') + '</table>' : '<p class="note">None.</p>') +
            (out.moved.length ? '<h2>Coach changes</h2><table class="t"><tr><th>Session</th><th>Coach</th><th>Instead of</th></tr>' + out.moved.map(function (sl) { return '<tr><td>' + esc(rsSlotLabel(sl)) + '</td><td>' + esc((C(out.plan[sl.key]) || {}).reg_no) + '</td><td>' + esc((C(base[sl.key]) || {}).reg_no) + '</td></tr>'; }).join('') + '</table>' : '') +
            (R.why ? '<p class="note">Reason: ' + esc(R.why) + '</p>' : '') + '<p class="note">Worked out from the Trip Register with run 8 hours and 5 hours rest and charging. Planned sessions are a forecast.</p>' +
            '<footer><span>EVGO Private Limited · Reschedule Plan</span><span>Computer-generated</span></footer>';
          pdfOut(w, 'EVGO Reschedule ' + X.reg_no + ' ' + nx.date, body);
        });
      };
    });
  }

  // ---------- Payment statement PDF ----------
  // Opens a print-ready statement in a new tab and the browser's "Save as PDF".
  // Day-wise, service-wise, coach-wise trips for Payments: one line per trip with both pilots and their per-trip amounts
  // (the same amounts used in the pilot-wise table above), a total for each day and a grand total.
  function payDayModel(trips, rows) {
    var rate = {}; rows.forEach(function (x) { rate[x.pilot.id] = x.rate; });
    var out = { days: [], trips: [], a1: 0, a2: 0 }, cur = null;
    trips.forEach(function (t) {
      if (t.status !== 'completed') return;
      var p1 = t.pilot1_id && rate[t.pilot1_id] != null ? P(t.pilot1_id) : null, p2 = t.pilot2_id && rate[t.pilot2_id] != null ? P(t.pilot2_id) : null;
      var y = { t: t, p1: p1, p2: p2, a1: p1 ? rate[p1.id] : 0, a2: p2 ? rate[p2.id] : 0 };
      if (!cur || cur.d !== t.travel_date) out.days.push(cur = { d: t.travel_date, l: [], a1: 0, a2: 0 });
      cur.l.push(y); cur.a1 += y.a1; cur.a2 += y.a2; out.a1 += y.a1; out.a2 += y.a2; out.trips.push(y);
    });
    return out;
  }
  function payDayHtml(dw, screen) {
    var dd = screen ? ' class="dsd"' : ' style="vertical-align:top;white-space:nowrap;border-right:1px solid #e3e8f0"', nw = ' style="white-space:nowrap"';
    var pc = function (p, a) { return p ? '<td' + nw + '>' + esc(p.full_name) + '</td><td class="r">' + inr(a) + '</td>' : '<td>—</td><td class="r">—</td>'; };
    return '<table class="' + (screen ? 'ds' : 't tl') + '"><thead><tr><th>Date</th><th>Service no.</th><th>Coach</th><th>Pilot 1</th><th class="r">Amount</th><th>Pilot 2</th><th class="r">Amount</th><th class="r">Trip total</th></tr></thead><tbody>' + dw.days.map(function (g) {
      return g.l.map(function (y, i) {
        var t = y.t;
        return '<tr' + (i || !screen ? '' : ' class="dsf"') + '>' + (i ? '' : '<td rowspan="' + g.l.length + '"' + dd + '><b>' + esc(fmt(g.d, true)) + '</b></td>') + '<td' + nw + ' title="' + esc(tripLabel(t)) + '">' + esc(tripCode(t) || tripLabel(t)) + '</td><td' + nw + '>' + esc((C(t.coach_id) || {}).reg_no || '—') + '</td>' + pc(y.p1, y.a1) + pc(y.p2, y.a2) + '<td class="r"><b>' + inr(y.a1 + y.a2) + '</b></td></tr>';
      }).join('') + '<tr class="dst"><td></td><td colspan="3">Day total · ' + g.l.length + ' trip' + (g.l.length > 1 ? 's' : '') + '</td><td class="r">' + inr(g.a1) + '</td><td></td><td class="r">' + inr(g.a2) + '</td><td class="r">' + inr(g.a1 + g.a2) + '</td></tr>';
    }).join('') + '<tr class="' + (screen ? 'total' : 'tot') + '"><td>Total</td><td colspan="3">' + dw.trips.length + ' trip' + (dw.trips.length > 1 ? 's' : '') + ' · ' + dw.days.length + ' day' + (dw.days.length > 1 ? 's' : '') + '</td><td class="r">' + inr(dw.a1) + '</td><td></td><td class="r">' + inr(dw.a2) + '</td><td class="r">' + inr(dw.a1 + dw.a2) + '</td></tr></tbody></table>';
  }
  function payPdf(o) { openPdf(function (w, logo) { payPdfWrite(w, o, logo); }); }
  // Signature boxes: room to sign above the line, then role, name and date.
  function pdfSign(list) {
    return '<div class="sign">' + list.map(function (x) { return '<div><span class="sl"></span><b>' + esc(x[0]) + '</b><small>' + esc(x[1]) + '</small><em>Name</em><em>Date</em></div>'; }).join('') + '</div>';
  }
  // Rupees in words, Indian style (lakh, crore).
  function inrWords(n) {
    n = Math.round(Math.abs(n)); if (!n) return 'Rupees Zero only';
    var a = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    var t = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    function two(x) { return x < 20 ? a[x] : t[Math.floor(x / 10)] + (x % 10 ? ' ' + a[x % 10] : ''); }
    function three(x) { return (x >= 100 ? a[Math.floor(x / 100)] + ' Hundred' + (x % 100 ? ' ' : '') : '') + (x % 100 ? two(x % 100) : ''); }
    var out = [], cr = Math.floor(n / 1e7), lk = Math.floor(n / 1e5) % 100, th = Math.floor(n / 1e3) % 100, rest = n % 1000;
    if (cr) out.push(three(cr) + ' Crore'); if (lk) out.push(two(lk) + ' Lakh'); if (th) out.push(two(th) + ' Thousand'); if (rest) out.push(three(rest));
    return 'Rupees ' + out.join(' ') + ' only';
  }
  // Date and time the report was generated, in India time.
  function genStamp() {
    try { return new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\b(am|pm)\b/, function (m) { return m.toUpperCase(); }) + ' IST'; }
    catch (e) { return new Date().toString(); }
  }
  function pdfTop(logo, h1, sub, meta) {
    return '<header>' + (logo ? '<img src="' + logo + '" alt="EVGO">' : '<b style="font-size:24px;color:#0b1f4d">EVGO</b>') + '<div class="co"><b>EVGO Private Limited</b><br>38-3-11, Indraneela, Punnammathota, MG Road<br>Vijayawada 520010, Andhra Pradesh<br>ukch@evgo.earth · +91 77468 77468</div></header>' +
      '<div class="band"></div><div class="title"><div><h1>' + esc(h1) + '</h1><div class="sub">' + esc(sub) + '</div></div><table class="meta">' +
      meta.map(function (m) { return '<tr><td>' + esc(m[0]) + '</td><td>' + esc(m[1]) + '</td></tr>'; }).join('') + '</table></div>';
  }
  function openPdf(write) {
    var w = window.open('', '_blank');
    if (!w) { toast('Allow pop-ups for this site to download the PDF.', true); return; }
    w.document.write('<p style="font-family:system-ui;padding:24px">Preparing the PDF…</p>');
    // The logo is embedded in the page so it always shows in the saved PDF.
    fetch(new URL('../assets/evgo-logo.png', location.href).href).then(function (r) { return r.blob(); }).then(function (bl) {
      return new Promise(function (res) { var fr = new FileReader(); fr.onload = function () { res(fr.result); }; fr.onerror = function () { res(''); }; fr.readAsDataURL(bl); });
    }).catch(function () { return ''; }).then(function (logo) { write(w, logo); });
  }
  function payPdfWrite(w, o, logo) {
    var wk = o.mode === 'week', nd = Math.round((parse(o.to) - parse(o.from)) / 864e5) + 1, rows = o.rows;
    var sumF = function (l, f) { return l.reduce(function (s, x) { return s + Number(f(x)); }, 0); };
    var ref = 'EVGO/PP/' + o.from.replace(/-/g, '') + '-' + o.to.replace(/-/g, '').slice(4) + '/' + (wk ? 'W' : 'M');
    var body = '<header>' + (logo ? '<img src="' + logo + '" alt="EVGO">' : '<b style="font-size:24px;color:#0b1f4d">EVGO</b>') + '<div class="co"><b>EVGO Private Limited</b><br>38-3-11, Indraneela, Punnammathota, MG Road<br>Vijayawada 520010, Andhra Pradesh<br>ukch@evgo.earth · +91 77468 77468</div></header>' +
      '<div class="band"></div>' +
      '<div class="title"><div><h1>Pilot Pay Statement</h1><div class="sub">' + (wk ? 'Weekly pay' : 'Monthly pay') + ' · ' + esc(rangeLabel(o.from, o.to)) + ' (' + nd + ' day' + (nd > 1 ? 's' : '') + ')</div></div>' +
      '<table class="meta"><tr><td>Reference</td><td>' + esc(ref) + '</td></tr><tr><td>Pay date</td><td>' + esc(fmt(o.payDate, true, true)) + '</td></tr><tr><td>Generated on</td><td>' + esc(genStamp()) + '</td></tr><tr><td>Prepared by</td><td>' + esc(S.email) + '</td></tr></table></div>' +
      '<div class="kp"><div><span>Total amount</span><b>' + inr(sumF(rows, function (x) { return x.net; })) + '</b><i>' + rows.length + ' pilot' + (rows.length === 1 ? '' : 's') + '</i></div>' +
      '<div><span>Trips in period</span><b>' + o.trips + '</b><i>one-way runs</i></div>' +
      '<div><span>Pilot trips</span><b>' + sumF(rows, function (x) { return x.trips.length; }) + '</b><i>at ' + (wk ? 'weekly' : 'monthly') + ' rate</i></div>' +
      '<div><span>Bonus / deduction</span><b>' + inr(sumF(rows, function (x) { return x.adjTotal; })) + '</b><i>net adjustments</i></div></div>';
    if (rows.length) body += '<h2>Pilot-wise amounts</h2><table class="t"><tr><th class="n">#</th><th>Pilot</th><th class="r">Trips</th><th class="r">Per trip</th><th class="r">Trip pay</th><th class="r">Bonus / deduction</th><th class="r">Net amount</th></tr>' +
      rows.map(function (x, i) {
        return '<tr><td class="n">' + (i + 1) + '</td><td><b>' + esc(x.pilot.full_name) + '</b>' + (x.pilot.phone ? '<div class="m">+91 ' + esc(x.pilot.phone) + '</div>' : '') + '</td><td class="r">' + x.trips.length + '</td><td class="r">' + inr(x.rate) + '</td><td class="r">' + inr(x.amount) +
          '</td><td class="r' + (x.adjTotal < 0 ? ' neg' : '') + '">' + (x.adjTotal ? inr(x.adjTotal) : '—') + '</td><td class="r"><b>' + inr(x.net) + '</b></td></tr>';
      }).join('') +
      '<tr class="tot"><td></td><td>Total</td><td class="r">' + sumF(rows, function (x) { return x.trips.length; }) + '</td><td></td><td class="r">' + inr(sumF(rows, function (x) { return x.amount; })) + '</td><td class="r">' + inr(sumF(rows, function (x) { return x.adjTotal; })) + '</td><td class="r">' + inr(sumF(rows, function (x) { return x.net; })) + '</td></tr></table>' +
      '<p class="words"><span>Total payable</span> ' + esc(inrWords(sumF(rows, function (x) { return x.net; }))) + '</p>';
    var adjAll = []; rows.forEach(function (x) { x.adj.forEach(function (a) { adjAll.push({ a: a, p: x.pilot }); }); });
    if (adjAll.length) body += '<h2>Bonus and deduction details</h2><table class="t"><tr><th>Date</th><th>Pilot</th><th>Reason</th><th class="r">Amount</th></tr>' +
      adjAll.map(function (y) { return '<tr><td>' + esc(fmt(y.a.on_date, true)) + '</td><td>' + esc(y.p.full_name) + '</td><td>' + esc(y.a.reason) + '</td><td class="r' + (y.a.amount < 0 ? ' neg' : '') + '">' + inr(y.a.amount) + '</td></tr>'; }).join('') + '</table>';
    else body += '<h2>Pilot-wise amounts</h2><p class="note">No trips in these dates.</p>';
    // Who worked which day: pilots × days, shown in blocks of 7 days so it fits the page.
    if (rows.length) {
      body += '<div class="keep"><h2>Who worked which day</h2><p class="note" style="margin:0 0 6px"><span class="sb s1">1</span> Pilot 1 &nbsp; <span class="sb s2">2</span> Pilot 2</p>';
      for (var b0 = 0; b0 < nd; b0 += 7) {
        var dd = []; for (var k = b0; k < Math.min(nd, b0 + 7); k++) dd.push(addDays(o.from, k));
        var pad = ''; for (var z = dd.length; z < 7; z++) pad += '<td></td>';
        body += '<table class="t wd"><tr><th>Pilot</th>' + dd.map(function (d) { var f = fmt(d, true).split(' '); return '<th class="c">' + esc(f[0]) + '<br>' + esc(f.slice(1).join(' ')) + '</th>'; }).join('') + pad.replace(/td/g, 'th') + '<th class="r">Trips</th></tr>' +
          rows.map(function (x) {
            var n = 0;
            return '<tr><td><b>' + esc(x.pilot.full_name) + '</b></td>' + dd.map(function (d) {
              var l = x.trips.filter(function (y) { return y.t.travel_date === d; }); n += l.length;
              return '<td class="c">' + l.map(function (y) { return '<span class="sb s' + y.seat + '">' + y.seat + '</span>'; }).join('') + '</td>';
            }).join('') + pad + '<td class="r"><b>' + n + '</b></td></tr>';
          }).join('') + '<tr class="tot"><td>Trips per day</td>' + dd.map(function (d) { var c = 0; rows.forEach(function (x) { x.trips.forEach(function (y) { if (y.t.travel_date === d) c++; }); }); return '<td class="c">' + (c ? c / 2 : '—') + '</td>'; }).join('') + pad + '<td class="r">' + rows.reduce(function (s, x) { return s + x.trips.filter(function (y) { return dd.indexOf(y.t.travel_date) >= 0; }).length; }, 0) / 2 + '</td></tr></table>' + (b0 === 0 ? '</div>' : '');
      }
    }
    body += '<div class="keep"><p class="note">One trip = one one-way run (for example Guntur → Hyderabad). Pilot 1 and Pilot 2 are each counted per trip at their own ' + (wk ? 'weekly' : 'monthly') + ' amount.</p>' +
      pdfSign([['Prepared by', 'Command Center'], ['Checked by', 'Accounts'], ['Approved by', 'Authorised signatory']]) + '</div>' +
      (o.dw && o.dw.trips.length ? '<h2>Annexure: day-wise, service-wise, coach-wise trips</h2>' + payDayHtml(o.dw, false) : '') +
      '<footer><span>EVGO Private Limited · Pilot Pay Statement · ' + esc(ref) + '</span><span>Computer-generated statement</span></footer>';
    pdfOut(w, 'EVGO Pilot Pay ' + o.from + ' to ' + o.to, body);
  }
  function pdfOut(w, title, body) {
    var css = '@page{size:A4;margin:0}*{box-sizing:border-box}body{margin:0;font-family:"Plus Jakarta Sans",system-ui,Arial,sans-serif;color:#0f172a;font-size:11.5px;line-height:1.45;-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
      '.pg{max-width:780px;margin:0 auto;padding:24px}header{display:flex;justify-content:space-between;align-items:flex-start}header img{height:46px}.co{text-align:right;color:#4b5875;font-size:10.5px}.co b{color:#0b1f4d;font-size:12.5px}' +
      '.band{height:5px;border-radius:3px;background:linear-gradient(90deg,#0a6fb5,#12a08a 55%,#6cc24a);margin:14px 0 18px}' +
      '.title{display:flex;justify-content:space-between;gap:20px;align-items:flex-start}h1{margin:0;font-size:22px;color:#0b1f4d;letter-spacing:-.01em}.title .sub{color:#12a08a;font-weight:700;margin-top:2px}' +
      '.meta{border-collapse:collapse;font-size:10.5px}.meta td{padding:2px 0 2px 14px;white-space:nowrap}.meta td:first-child{color:#4b5875}.meta td:last-child{font-weight:700;text-align:right}' +
      '.kp{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:18px 0 6px}.kp div{border:1px solid #e3e8f0;border-radius:10px;padding:10px 12px;background:#f6f9fc}.kp span{display:block;color:#4b5875;font-size:10px;text-transform:uppercase;letter-spacing:.05em}.kp b{display:block;font-size:18px;color:#0b1f4d;margin:2px 0}.kp i{font-style:normal;color:#4b5875;font-size:10px}' +
      '.kp div:first-child{background:#0b1f4d;border-color:#0b1f4d}.kp div:first-child span,.kp div:first-child i{color:#b9c7e4}.kp div:first-child b{color:#fff}' +
      '.kp2{margin-top:0}.kp2 div:first-child{background:#e6f6ef;border-color:#cfe9e0}.kp2 div:first-child span,.kp2 div:first-child i{color:#4b5875}.kp2 div:first-child b{color:#0b1f4d}.trr td{font-size:9.5px;padding:5px 6px}.trr th{padding:6px;font-size:8.5px}.nw{white-space:nowrap}.t tr.dy td{background:#eef3fa!important;font-weight:800;color:#0b1f4d;padding:5px 8px;font-size:10.5px}' +
      'h2{font-size:13px;color:#0b1f4d;margin:20px 0 8px;padding-bottom:4px;border-bottom:2px solid #12a08a;display:inline-block}' +
      '.t{width:100%;border-collapse:collapse}.t th{background:#0b1f4d;color:#fff;font-size:9.5px;text-transform:uppercase;letter-spacing:.05em;padding:7px 8px;text-align:left}.t th:first-child{border-radius:6px 0 0 6px}.t th:last-child{border-radius:0 6px 6px 0}' +
      '.t td{padding:7px 8px;border-bottom:1px solid #e3e8f0;vertical-align:top}.t tr:nth-child(even) td{background:#f8fafc}.t tr{page-break-inside:avoid}.r{text-align:right;white-space:nowrap}.c{text-align:center}.n{width:26px;color:#4b5875}.m{color:#4b5875;font-size:10px}.neg{color:#c2410c}' +
      '.pls tr.hd td{background:#fff!important;font-weight:800;color:#0b1f4d;text-transform:uppercase;font-size:9.5px;letter-spacing:.05em;padding-top:12px;border-bottom:2px solid #cfd8e6}.pls tr.ind td:first-child{padding-left:18px}.pls tr.sum td,.pls tr.sum2 td{font-weight:800;color:#0b1f4d;background:#f1f5fa!important}.pls tr.big td{font-weight:800;font-size:12.5px;color:#0b1f4d;background:#e6f6ef!important}.pls td.sub{color:#4b5875;font-size:10px}.pls .neg,.pls tr.big td.neg{color:#c2410c}' +
      '.t tr.tot td{background:#e6f6ef!important;font-weight:800;color:#0b1f4d;border-bottom:0}.st{display:inline-block;padding:1px 8px;border-radius:99px;font-size:9.5px;font-weight:700}.st.ok{background:#e6f6ef;color:#0f7a55}.st.hold{background:#fff4e0;color:#b45309}' +
      '.sb{display:inline-block;min-width:16px;padding:1px 4px;margin:1px;border-radius:5px;font-size:9.5px;font-weight:800;text-align:center}.sb.s1{background:#e3eefb;color:#0a6fb5}.sb.s2{background:#e3f4ec;color:#0f7a55}.wd{margin-bottom:10px;table-layout:fixed;page-break-inside:avoid}.wd th:first-child,.wd td:first-child{width:24%}.wd td,.wd th{padding:5px 6px}' +
      '.note{color:#4b5875;font-size:10px;margin:8px 0 0}.keep{page-break-inside:avoid;break-inside:avoid}' +
      '.sign{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;margin:16px 0 6px;page-break-inside:avoid;break-inside:avoid}.sign div{border:1px solid #e3e8f0;border-radius:10px;padding:10px 12px 8px;text-align:center;color:#0b1f4d}.sign .sl{display:block;height:62px;border-bottom:1px solid #0f172a;margin-bottom:8px}.sign b{display:block;font-size:11.5px}.sign small{display:block;color:#4b5875;font-size:10px;margin-bottom:4px}.sign em{display:block;font-style:normal;text-align:left;color:#4b5875;font-size:9.5px;border-bottom:1px dotted #94a3b8;padding:9px 0 2px}' +
      '.words{margin:8px 0 0;padding:8px 12px;border-left:3px solid #12a08a;background:#f6f9fc;font-weight:700;color:#0b1f4d;font-size:11px}.words span{color:#4b5875;font-weight:400;margin-right:6px}' +
      '.t tr.dst td{background:#eef2f7;font-weight:700}.rcv{width:120px}td.rcv{border-left:1px dashed #cbd5e1}.wd th{white-space:nowrap;line-height:1.25}.tl td{font-size:10.5px;padding:5px 7px}' +
      '.pt{width:100%;border-collapse:collapse}.pt>thead>tr>td,.pt>tfoot>tr>td,.pt>tbody>tr>td{padding:0 12mm}.ph{height:12mm}.pf{height:14mm;display:flex;align-items:flex-start}.pf footer{flex:1}' +
      'footer{display:flex;justify-content:space-between;border-top:1px solid #e3e8f0;padding-top:6px;color:#4b5875;font-size:9.5px}.bar{text-align:center;padding:12px;background:#f3f7fb;font-family:system-ui}.bar button{font:inherit;font-weight:700;padding:9px 18px;border-radius:99px;border:0;background:#0b1f4d;color:#fff;cursor:pointer}' +
      '.conf{display:flex;align-items:center;justify-content:center;gap:10px;margin:12px 0 0;padding:7px 12px;border:1.5px solid #c2410c;border-radius:8px;background:#fdeae2;color:#c2410c;font-size:12px}.conf b{text-transform:uppercase;letter-spacing:.12em;font-weight:800}.conf span{font-weight:700}.conf b:after{content:"";display:inline-block;width:1px;height:12px;background:#c2410c;margin-left:10px;vertical-align:-1px}.conf+.band{margin-top:12px}footer b.cf{color:#c2410c;text-transform:uppercase;letter-spacing:.06em}' +
      '@media print{.bar{display:none}.pg{padding:0;max-width:none}}@media screen{.pt>thead>tr>td,.pt>tbody>tr>td,.pt>tfoot>tr>td{padding:0}.ph{height:0}}';
    // The footer repeats at the bottom of every page; page margins come from the table so the browser adds no date or URL lines.
    var foot = ''; body = body.replace(/<footer>[\s\S]*?<\/footer>/, function (m) { foot = m.replace(/<span>([^<]*)<\/span><\/footer>$/, '<span>$1 · Generated ' + esc(genStamp()) + '</span></footer>'); return ''; });
    // Highly confidential: prominent line under the letterhead, and repeated in every page footer.
    body = body.replace('</header>', '</header><div class="conf"><b>Highly confidential</b><span>Do not share with others.</span></div>');
    foot = foot.replace('<footer><span>', '<footer><span><b class="cf">Highly confidential</b> · ');
    body = '<table class="pt"><thead><tr><td><div class="ph"></div></td></tr></thead><tfoot><tr><td><div class="pf">' + foot + '</div></td></tr></tfoot><tbody><tr><td>' + body + '</td></tr></tbody></table>';
    w.document.open();
    w.document.write('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + '</title><link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap" rel="stylesheet"><style>' + css + '</style></head><body>' +
      '<div class="bar"><button onclick="window.print()">Save as PDF / Print</button></div><div class="pg">' + body + '</div></body></html>');
    w.document.close();
    var go = function () { try { w.focus(); w.print(); } catch (e) {} };
    var img = w.document.images[0];
    var ready = function () { (w.document.fonts && w.document.fonts.ready ? w.document.fonts.ready : Promise.resolve()).then(function () { setTimeout(go, 250); }); };
    if (img && !img.complete) { img.onload = ready; img.onerror = ready; } else ready();
  }

  // ---------- Suggestions ----------
  // Everyone who can sign in (Share Holders and Auditors too) can suggest a new feature or a change. Only the Admin accepts or
  // rejects (with an optional reason) and ticks Executed. Nobody can edit or delete a suggestion; the database enforces this.
  var SGS = { pending: ['Pending', 't-warn'], accepted: ['Accepted', 't-info'], rejected: ['Rejected', 't-bad'], executed: ['Executed', 't-ok'] };
  var SGK = { feature: 'New feature', change: 'Change to something' };
  function sgWhen(ts) { var p = istParts(ts); return p.day + ', ' + p.time; }
  function sgWho(name, email) { return name || (email ? String(email).split('@')[0] : '—'); }
  // Thumbs up / down bar on a suggestion card: counts, who voted, and the signed-in person's own vote highlighted.
  // Everyone can vote on other people's suggestions (one vote each; tap again to take it back). Not on your own.
  function sgVotes(x, l) {
    var own = x.created_by === S.email, mine = l.filter(function (v) { return v.voter === S.email; })[0], my = mine ? mine.vote : 0;
    var nm = function (v) { return v.voter === S.email ? 'You' : sgWho(v.voter_name, v.voter); };
    var up = l.filter(function (v) { return v.vote === 1; }), dn = l.filter(function (v) { return v.vote === -1; });
    var btn = function (val, ic, arr, lab) { var on = my === val;
      return '<button type="button" class="sg-vb' + (val > 0 ? ' up' : ' dn') + (on ? ' on' : '') + '" data-v="' + val + '" aria-pressed="' + on + '"' + (own ? ' disabled' : '') +
        ' title="' + (own ? 'You cannot vote on your own suggestion' : on ? 'Tap again to take back your ' + lab : lab) + '" aria-label="' + lab + ', ' + arr.length + '"><span aria-hidden="true">' + ic + '</span><b>' + arr.length + '</b></button>'; };
    var who = (up.length ? '👍 ' + up.map(nm).map(esc).join(', ') : '') + (up.length && dn.length ? ' · ' : '') + (dn.length ? '👎 ' + dn.map(nm).map(esc).join(', ') : '');
    return '<div class="sg-vote" data-id="' + x.id + '">' + btn(1, '👍', up, 'Thumbs up') + btn(-1, '👎', dn, 'Thumbs down') +
      '<span class="sub sg-vw">' + (own ? 'Your suggestion: others vote' + (who ? ' · ' : '') : !l.length ? 'Be the first to give your view' : '') + who + '</span></div>';
  }
  function vSugg() {
    var G = S.sg || (S.sg = { tab: 'pending' });
    // Thumbs up / down: if the votes table is not there yet (SQL section 22 not run), the page still works without votes.
    var votesP = qAll(function () { return sb.from('pilot_suggestion_votes').select('id,suggestion_id,voter,voter_name,vote').order('id'); }).catch(function () { return null; });
    return fresh(Promise.all([q(sb.from('pilot_suggestions').select('*').order('created_at', { ascending: false }).limit(2000)), votesP])).then(function (res) {
      var all = res[0], V = res[1], vs = {};
      if (V) V.forEach(function (v) { (vs[v.suggestion_id] = vs[v.suggestion_id] || []).push(v); });
      var byId = {}; all.forEach(function (x) { byId[x.id] = x; });
      var n = { pending: 0, accepted: 0, rejected: 0, executed: 0 }; all.forEach(function (x) { n[x.status]++; });
      var list = all.filter(function (x) { return G.tab === 'all' || x.status === G.tab; });
      var key = function (x) { return x.status === 'executed' ? x.executed_at : x.status === 'pending' ? x.created_at : x.decided_at || x.created_at; };
      list.sort(function (a, b) { return key(a) < key(b) ? 1 : -1; });
      var h = '<div class="row"><h2>Suggestions</h2></div><p class="muted small" style="margin-top:-6px">Ideas for a new feature or a change to this portal. Everyone can add one and see them all. ' +
        (S.admin ? 'As Admin, you accept or reject each one, tick Executed when it is done, and can use Edit to change the status at any time (the words only while Pending).' : 'You can edit your own suggestion while it is Pending. The Admin accepts or rejects each one and ticks Executed when it is done.') + '</p>' +
        '<div class="card"><h3>Make a suggestion</h3><form id="sg-f" novalidate>' +
          '<div class="sg-grid"><div><label for="sg-k">Type</label><select id="sg-k"><option value="feature">New feature</option><option value="change">Change to something</option></select></div></div>' +
          '<label for="sg-t">Your suggestion in one line</label><input id="sg-t" maxlength="200" placeholder="e.g. Show coach mobile number in Trip Register">' +
          '<label for="sg-d">More details (optional)</label><textarea id="sg-d" rows="3" maxlength="3000" placeholder="Why it helps, how it should work"></textarea>' +
          '<div class="row" style="margin:10px 0 0"><button class="btn" id="sg-b">Send suggestion</button><span class="sub">Your name and the time are added automatically.</span></div><p class="err" id="sg-err" role="alert"></p>' +
        '</form></div>' +
        '<div class="chips sg-tabs" role="tablist">' + ['pending', 'accepted', 'rejected', 'executed', 'all'].map(function (k) {
          return '<button type="button" class="chip' + (G.tab === k ? ' on' : '') + '" data-sgt="' + k + '">' + (k === 'all' ? 'All' : SGS[k][0]) + ' <b>' + (k === 'all' ? all.length : n[k]) + '</b></button>'; }).join('') + '</div>' +
        (list.length ? list.map(function (x) {
          var st = SGS[x.status] || [x.status, 't-grey'], acts = '';
          if (S.admin) {
            var edit = '<button class="iconbtn" data-sge>Edit</button>';
            if (x.status === 'pending') acts = '<div class="sg-act" data-id="' + x.id + '"><button class="btn sm" data-sga="accepted">Accept</button><button class="btn sm g sg-rej" data-sga="rejected">Reject</button>' + edit + '</div>';
            else if (x.status === 'accepted' || x.status === 'executed') acts = '<div class="sg-act" data-id="' + x.id + '"><label class="sg-ex"><input type="checkbox" data-sgx' + (x.status === 'executed' ? ' checked' : '') + '> Executed</label>' + edit + '</div>';
            else acts = '<div class="sg-act" data-id="' + x.id + '">' + edit + '</div>';
          } else if (x.created_by === S.email && x.status === 'pending') acts = '<div class="sg-act" data-id="' + x.id + '"><button class="iconbtn" data-sge>Edit</button></div>';
          var dec = x.status !== 'pending' && x.decided_at ? '<p class="sg-dec ' + (x.status === 'rejected' ? 'no' : 'yes') + '"><b>' + (x.status === 'rejected' ? 'Rejected' : 'Accepted') + '</b> by ' + esc(sgWho(x.decided_name, x.decided_by)) + ' · ' + esc(sgWhen(x.decided_at)) +
            (x.reason ? '<br><span>Reason: ' + esc(x.reason) + '</span>' : '') + (x.status === 'executed' && x.executed_at ? '<br><b>Executed</b> · ' + esc(sgWhen(x.executed_at)) : '') + '</p>' : '';
          return '<div class="card sg"><div class="sg-h"><span class="tag ' + st[1] + '">' + st[0] + '</span><span class="tag t-grey">' + esc(SGK[x.kind] || x.kind) + '</span>' + '<span class="sp"></span><span class="sub">#' + x.id + '</span></div>' +
            '<h3>' + esc(x.title) + '</h3>' + (x.details ? '<p class="sg-d">' + esc(x.details) + '</p>' : '') +
            '<p class="sub sg-by">Suggested by ' + esc(sgWho(x.created_name, x.created_by)) + ' · ' + esc(sgWhen(x.created_at)) + '</p>' + (V ? sgVotes(x, vs[x.id] || []) : '') + dec + acts + '</div>';
        }).join('') : '<div class="card"><p class="empty">' + (G.tab === 'all' ? 'No suggestions yet. Be the first!' : 'No ' + SGS[G.tab][0].toLowerCase() + ' suggestions.') + '</p></div>');
      main.innerHTML = h;
      main.querySelectorAll('.sg-vote [data-v]').forEach(function (b) { b.onclick = function () {
        var id = +b.closest('.sg-vote').dataset.id, v = +b.dataset.v, mine = (vs[id] || []).filter(function (x) { return x.voter === S.email; })[0], p;
        main.querySelectorAll('.sg-vote[data-id="' + id + '"] [data-v]').forEach(function (x) { x.disabled = true; });
        if (mine && mine.vote === v) p = q(sb.from('pilot_suggestion_votes').delete().eq('id', mine.id).select());
        else if (mine) p = q(sb.from('pilot_suggestion_votes').update({ vote: v }).eq('id', mine.id).select());
        else p = q(sb.from('pilot_suggestion_votes').insert({ suggestion_id: id, vote: v }).select());
        p.then(function () { route_(); }).catch(function (er) { toast(friendly(er), true); route_(); });
      }; });
      main.querySelectorAll('[data-sgt]').forEach(function (b) { b.onclick = function () { G.tab = b.dataset.sgt; route_(); }; });
      $('sg-f').addEventListener('submit', function (e) {
        e.preventDefault(); var t = $('sg-t').value.trim().replace(/\s+/g, ' '), b = $('sg-b');
        if (t.length < 3) { $('sg-err').textContent = 'Write your suggestion in one line.'; $('sg-t').focus(); return; }
        b.disabled = true; $('sg-err').textContent = '';
        q(sb.from('pilot_suggestions').insert({ status: 'pending', kind: $('sg-k').value, title: t, details: $('sg-d').value.trim() || null }).select())
          .then(function () { S.dirty = false; G.tab = 'pending'; toast('Thank you! Your suggestion is in Pending.'); route_(); })
          .catch(function (er) { b.disabled = false; $('sg-err').textContent = friendly(er); });
      });
      function setStatus(id, status, reason, el) {
        var row = { status: status }; if (reason !== undefined) row.reason = reason || null;
        if (el) el.disabled = true;
        q(sb.from('pilot_suggestions').update(row).eq('id', id).select()).then(function (r) { if (!r || !r.length) throw new Error('permission denied');
          toast(status === 'accepted' ? 'Suggestion accepted' : status === 'rejected' ? 'Suggestion rejected' : status === 'executed' ? 'Marked as executed' : 'Moved to Pending'); S.dirty = false; route_(); })
          .catch(function (er) { if (el) el.disabled = false; toast(friendly(er), true); });
      }
      main.querySelectorAll('.sg-act').forEach(function (box) {
        var id = +box.dataset.id;
        box.querySelectorAll('[data-sga]').forEach(function (b) { b.onclick = function () {
          var acc = b.dataset.sga === 'accepted';
          box.innerHTML = '<label for="sg-r' + id + '">' + (acc ? 'Accept' : 'Reject') + ': reason or note (optional)</label><input id="sg-r' + id + '" maxlength="1000" placeholder="' + (acc ? 'e.g. Good idea, will add next week' : 'e.g. Already possible from Trip Register') + '">' +
            '<div class="row" style="margin:8px 0 0"><button class="btn sm' + (acc ? '' : ' sg-no') + '" data-ok>' + (acc ? 'Confirm accept' : 'Confirm reject') + '</button><button class="iconbtn" data-cancel>Cancel</button></div>';
          var inp = $('sg-r' + id); inp.focus();
          box.querySelector('[data-cancel]').onclick = function () { S.dirty = false; route_(); };
          box.querySelector('[data-ok]').onclick = function () { setStatus(id, b.dataset.sga, inp.value.trim(), this); };
          inp.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); box.querySelector('[data-ok]').click(); } };
        }; });
        var x = box.querySelector('[data-sgx]'); if (x) x.onchange = function () { setStatus(id, x.checked ? 'executed' : 'accepted', undefined, x); };
        var ed = box.querySelector('[data-sge]'); if (ed) ed.onclick = function () {
          // Edit: the author and the Admin can change the words (type, title, details); only the Admin also sees Status and Reason.
          var cur = byId[id] || {}, pend = cur.status === 'pending';
          box.innerHTML = (!pend ? '' : '<div class="sg-edit sg-edw"><div><label for="sg-ek' + id + '">Type</label><select id="sg-ek' + id + '">' + Object.keys(SGK).map(function (k) { return '<option value="' + k + '"' + (cur.kind === k ? ' selected' : '') + '>' + SGK[k] + '</option>'; }).join('') + '</select></div>' +
            '<div><label for="sg-et' + id + '">Suggestion in one line</label><input id="sg-et' + id + '" maxlength="200" value="' + esc(cur.title || '') + '"></div></div>' +
            '<div class="sg-edit sg-edd"><div><label for="sg-ed' + id + '">More details (optional)</label><textarea id="sg-ed' + id + '" rows="4" maxlength="3000">' + esc(cur.details || '') + '</textarea></div></div>') +
            (S.admin ? '<div class="sg-edit"><div><label for="sg-s' + id + '">Status</label><select id="sg-s' + id + '">' + ['pending', 'accepted', 'rejected', 'executed'].map(function (k) { return '<option value="' + k + '"' + (cur.status === k ? ' selected' : '') + '>' + SGS[k][0] + '</option>'; }).join('') + '</select></div>' +
              '<div><label for="sg-r' + id + '">Reason or note (optional)</label><input id="sg-r' + id + '" maxlength="1000" value="' + esc(cur.reason || '') + '"></div></div>' +
              '<p class="sub" style="margin:6px 0 0">Pending clears the decision and reason.</p>' : '') +
            '<p class="err" id="sg-ee' + id + '" role="alert"></p><div class="row" style="margin:8px 0 0"><button class="btn sm" data-ok>Save</button><button class="iconbtn" data-cancel>Cancel</button></div>';
          if (pend) $('sg-et' + id).focus();
          box.querySelector('[data-cancel]').onclick = function () { S.dirty = false; route_(); };
          box.querySelector('[data-ok]').onclick = function () {
            var row = {}, me = this;
            // the words can be changed only while the suggestion is Pending (the database enforces this too)
            if (pend) { var t = $('sg-et' + id).value.trim().replace(/\s+/g, ' '), d = $('sg-ed' + id).value.trim(), k = $('sg-ek' + id).value;
              if (t.length < 3) { $('sg-ee' + id).textContent = 'Write the suggestion in one line.'; $('sg-et' + id).focus(); return; }
              if (t !== cur.title) row.title = t; if (d !== (cur.details || '')) row.details = d || null; if (k !== cur.kind) row.kind = k; }
            var stChanged = false;
            if (S.admin) { var st = $('sg-s' + id).value, r = $('sg-r' + id).value.trim();
              if (st !== cur.status) { row.status = st; stChanged = true; if (st !== 'pending') row.reason = r || null; }
              else if (r !== (cur.reason || '')) row.reason = r || null; }
            if (!Object.keys(row).length) { S.dirty = false; route_(); return; }
            me.disabled = true;
            q(sb.from('pilot_suggestions').update(row).eq('id', id).select()).then(function (rr) { if (!rr || !rr.length) throw new Error('permission denied');
              toast(stChanged ? (row.status === 'accepted' ? 'Suggestion accepted' : row.status === 'rejected' ? 'Suggestion rejected' : row.status === 'executed' ? 'Marked as executed' : 'Moved to Pending') : 'Suggestion saved'); S.dirty = false; route_(); })
              .catch(function (er) { me.disabled = false; $('sg-ee' + id).textContent = friendly(er); });
          };
        };
      });
    }).catch(function (e) {
      if (/pilot_suggestions|schema cache|does not exist/i.test(String(e && e.message || e))) { main.innerHTML = '<div class="row"><h2>Suggestions</h2></div>' + setupNote('Suggestions'); return; }
      throw e;
    });
  }

  // ---------- Settings ----------
  function vSettings() {
    var st = S.settings, dis = S.admin ? '' : ' disabled';
    var dayOpts = [1, 2, 3, 4, 5, 6, 7].map(function (d) { return '<option value="' + d + '"' + (Number(st.weekly_pay_day) === d ? ' selected' : '') + '>' + DOWL[d % 7] + '</option>'; }).join('');
    var mdOpts = []; for (var d = 1; d <= 28; d++) mdOpts.push('<option value="' + d + '"' + (Number(st.monthly_pay_day) === d ? ' selected' : '') + '>' + d + (d === 1 ? 'st' : d === 2 ? 'nd' : d === 3 ? 'rd' : 'th') + ' of next month</option>');
    var h = '<div class="row"><h2>Settings</h2></div>' + (S.admin ? '' : '<div class="warn" style="margin-bottom:14px">Only an admin can change the pay day and who can sign in.</div>') +
      '<div class="grid two"><div class="card"><h3>Pay day</h3><p class="sub" style="margin-top:-4px">Per trip amounts are set for each pilot on the Pilots tab.</p>' +
      '<div class="setrow"><label for="s-wd">Weekly pay day (after the To date)</label><select id="s-wd"' + dis + '>' + dayOpts + '</select></div>' +
      '<div class="setrow"><label for="s-md">Monthly pay day</label><select id="s-md"' + dis + '>' + mdOpts.join('') + '</select></div>' +
      (S.admin ? '<button class="btn" id="s-save" style="margin-top:14px">Save pay day</button>' : '') + '</div>' +
      '<div class="card"><h3>Who can sign in?</h3><div class="scroll"><table><tr><th>Email</th><th>Name</th><th>Role</th><th></th></tr>' +
      S.staff.map(function (s) {
        // Admin is fixing this person's name or email: the row turns into boxes with Save / Cancel.
        if (S.admin && S.stEdit === s.email) { var me = s.email === S.email;
          return '<tr class="st-ed"><td><input id="se-e" type="email" value="' + esc(s.email) + '" aria-label="Email"' + (me ? ' disabled title="You cannot change your own email while signed in with it"' : '') + '></td><td><input id="se-n" value="' + esc(s.full_name || '') + '" aria-label="Name"></td>' +
            '<td colspan="2" class="nw"><button class="btn g sm" id="se-save">Save</button> <button class="iconbtn" id="se-cancel">Cancel</button></td></tr>' +
            '<tr class="st-ed st-msg"><td colspan="4"><p class="err" id="se-err" role="alert"></p>' + (me ? '' : '<p class="sub">Fix a wrongly typed email here. After saving, only the new email can sign in. Past trips and the Activity Log keep the email used at the time.</p>') + '</td></tr>'; }
        return '<tr><td>' + esc(s.email) + '</td><td><span class="st-nm">' + esc(s.full_name || '') + (S.admin ? '<button class="iconbtn st-edb" data-sted="' + esc(s.email) + '" title="Edit name or email" aria-label="Edit name or email of ' + esc(s.email) + '">✎ Edit</button>' : '') + '</span></td><td>' + (s.active && S.admin && s.email !== S.email ? '<select class="rolesel" data-role="' + esc(s.email) + '" aria-label="Role of ' + esc(s.email) + '">' + [['executive', 'CC Executive'], ['shareholder', 'Share Holder'], ['auditor', 'Auditor'], ['admin', 'Admin']].map(function (o) { return '<option value="' + o[0] + '"' + (s.role === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' : s.active ? (s.role === 'admin' ? '<span class="tag t-info">Admin</span>' : s.role === 'shareholder' ? '<span class="tag t-grey">Share Holder · view only</span>' : s.role === 'auditor' ? '<span class="tag t-grey">Auditor · view only</span>' : 'Command Center Executive') : '<span class="tag t-grey">Removed</span>') + '</td><td>' + (S.admin && s.email !== S.email ? '<button class="iconbtn" data-staff="' + esc(s.email) + '" data-on="' + (s.active ? 0 : 1) + '">' + (s.active ? 'Remove' : 'Restore') + '</button>' : '') + '</td></tr>'; }).join('') + '</table></div>' +
      (S.admin ? '<form id="sf" class="form" style="margin-top:12px;grid-template-columns:1fr 1fr" novalidate><div><label for="sf-e">Email</label><input id="sf-e" type="email"></div><div><label for="sf-n">Name</label><input id="sf-n"></div>' +
        '<div><label for="sf-r">Role</label><select id="sf-r"><option value="executive">Command Center Executive</option><option value="shareholder">Share Holder (view only)</option><option value="auditor">Auditor (view only)</option><option value="admin">Admin</option></select></div><div style="align-self:end"><button class="btn g">Add person</button></div><p class="err full" id="sf-err"></p></form>' +
        '<p class="sub"><b>Command Center Executives</b> can add and edit trips, pilots, charging, bonuses and deductions, and add coaches, services and stations. <b>Share Holders</b> and <b>Auditors</b> can see every tab and download Excel and PDF reports, but cannot add, edit or delete anything. <b>Admins</b> can do everything, including editing, stopping or deleting coaches and services, deleting trips, and changing the pay day and who can sign in.</p>' : '') + '</div></div>';
    main.innerHTML = h;
    if ($('s-save')) $('s-save').onclick = function () {
      after(sb.from('pay_settings').update({ weekly_pay_day: +$('s-wd').value, monthly_pay_day: +$('s-md').value, updated_by: S.email, updated_at: new Date().toISOString() }).eq('id', 1).select(), 'Pay day saved');
    };
    // Admin can change a person's role straight from the list (no need to remove and add again).
    main.querySelectorAll('[data-role]').forEach(function (sl) { sl.onchange = function () { sl.disabled = true; after(sb.from('pilot_staff').update({ role: sl.value }).eq('email', sl.dataset.role).select(), 'Role changed to ' + roleName(sl.value)); }; });
    // Admin can fix a wrongly typed email or change a name. Past records (trips, Activity Log) keep the email used at the time.
    main.querySelectorAll('[data-sted]').forEach(function (b) { b.onclick = function () { S.stEdit = b.dataset.sted; vSettings(); var f = $('se-e').disabled ? $('se-n') : $('se-e'); f.focus(); }; });
    if ($('se-cancel')) $('se-cancel').onclick = function () { S.stEdit = null; vSettings(); };
    if ($('se-save')) $('se-save').onclick = function () {
      var was = S.stEdit, em = $('se-e').value.trim().toLowerCase(), nm = $('se-n').value.trim(), row = { full_name: nm || null };
      if (was !== S.email) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { $('se-err').textContent = 'Please enter a valid email.'; return; }
        if (em !== was && S.staff.some(function (x) { return x.email === em; })) { $('se-err').textContent = em + ' is already on the list.'; return; }
        if (em !== was) row.email = em;
      }
      $('se-save').disabled = true; S.stEdit = null; // closes the boxes once saved; on an error they stay open with the message
      after(sb.from('pilot_staff').update(row).eq('email', was).select(), row.email ? 'Saved. ' + em + ' can now sign in (' + was + ' no longer can).' : 'Name saved', 'se-err').then(function () { if ($('se-save')) { $('se-save').disabled = false; S.stEdit = was; } });
    };
    main.querySelectorAll('[data-staff]').forEach(function (b) { b.onclick = function () { after(sb.from('pilot_staff').update({ active: b.dataset.on === '1' }).eq('email', b.dataset.staff).select(), 'Updated'); }; });
    if ($('sf')) $('sf').addEventListener('submit', function (e) {
      e.preventDefault(); var em = $('sf-e').value.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { $('sf-err').textContent = 'Please enter a valid email.'; return; }
      after(sb.from('pilot_staff').upsert({ email: em, full_name: $('sf-n').value.trim() || null, role: $('sf-r').value, active: true }).select(), 'Added', 'sf-err');
    });
  }

  // ---------- Activity Log (Admin only) ----------
  // Who signed in and out, what they downloaded and what they added, edited or deleted.
  // The database lets only an Admin read it, and nobody can change or delete it.
  var AK = { signin: ['Signed in', 't-ok'], signout: ['Signed out', 't-grey'], auto_signout: ['Auto signed out', 't-grey'], denied: ['Sign-in refused', 't-bad'],
    download: ['Download', 't-info'], view: ['Viewed document', 't-info'], add: ['Added', 't-ok'], edit: ['Edited', 't-warn'], delete: ['Deleted', 't-bad'] };
  var AREA = { auth: 'Sign in / out', signin: 'Sign in / out', trips: 'Trips', trip_charges: 'Charging', pilots: 'Pilots', pilot_documents: 'Pilot documents', pilot_doc_types: 'Document types',
    coaches: 'Coaches', services: 'Services', charging_stations: 'Charging stations', station_prices: 'Unit prices', pilot_staff: 'People & roles', pay_settings: 'Pay day', pilot_adjustments: 'Bonuses & deductions', pilot_suggestions: 'Suggestions', toll_daily: 'Daily tolls', amenity_rates: 'Amenity budget', pl_rates: 'P&L rates (GST, commission, maintenance)', expense_heads: 'Expense heads', fleet_expenses: 'Expenses', coach_loans: 'Loans', loan_emis: 'EMIs', pilot_events: 'Calendar', pilot_suggestion_votes: 'Suggestion votes' };
  var AFIELD = { role: 'Role', email: 'Email', weekly_pay_day: 'Weekly pay day', monthly_pay_day: 'Monthly pay day', units: 'Units (kWh)', station_id: 'Station', name: 'Name', place: 'Place',
    amount: 'Amount', reason: 'Reason', on_date: 'Date', doc_no: 'Number', expires_on: 'Expires on', trip_id: 'Trip', pilot_id: 'Pilot', has_number: 'Has a number', has_expiry: 'Has an expiry date', price: 'Unit price (₹ per kWh, excl. GST)', from_date: 'With effect from', note: 'Note', pay_cycle: 'Usually paid', status: 'Status', rate: 'Budget (₹ per passenger)', title: 'Task', at_time: 'Time (IST)', details: 'Notes', visible_to: 'Who can see' };
  function areaName(a) { return AREA[a] || a || '—'; }
  function istParts(ts) {
    var d = new Date(ts), o = { timeZone: 'Asia/Kolkata' };
    try {
      return { date: d.toLocaleDateString('en-CA', o), day: d.toLocaleDateString('en-IN', Object.assign({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }, o)),
        time: d.toLocaleTimeString('en-IN', Object.assign({ hour: 'numeric', minute: '2-digit', hour12: true }, o)).replace(/\b(am|pm)\b/, function (m) { return m.toUpperCase(); }) };
    } catch (e) { return { date: d.toISOString().slice(0, 10), day: d.toDateString(), time: d.toTimeString().slice(0, 8) }; }
  }
  function istIso(day, end) { return new Date(day + (end ? 'T23:59:59.999' : 'T00:00:00.000') + '+05:30').toISOString(); }
  function aval(k, v) {
    if (k === 'visible_to') return Array.isArray(v) && v.length ? v.join(', ') : 'Everyone';
    if (v == null || v === '') return '(blank)';
    if (k === 'station_id') return (ST(+v) || {}).name || '#' + v;
    if (k === 'pilot_id') return pname(+v);
    if (k === 'role') return roleName(v);
    if (k === 'weekly_pay_day') return DOWL[+v % 7];
    if (k === 'amount') return inr(v);
    if (k === 'price') return rate2(v);
    if (k === 'rate') return rate2(v);
    if (k === 'at_time') return evTime(v);
    if (k === 'on_date' || k === 'expires_on' || k === 'from_date') return fmt(v, false, true);
    if (k === 'has_number' || k === 'has_expiry') return v ? 'Yes' : 'No';
    return fval(k, v);
  }
  function tripIdent(t) {
    if (!t) return '';
    var rt = t.origin ? t.origin + ' → ' + t.destination : route(V(t.service_id));
    return (t.travel_date ? fmt(t.travel_date, true, true) : '') + (t.dep_time ? ' · ' + hhmm(t.dep_time) : '') + ' · ' + rt + (t.coach_id ? ' · ' + ((C(t.coach_id) || {}).reg_no || '') : '');
  }
  // One readable line for each entry.
  function actText(a, all) {
    var d = a.details || {}, r = d.row || {}, k = a.kind;
    if (k === 'signin') return 'Signed in' + (d.screen ? ' · screen ' + d.screen : '');
    if (k === 'signout' || k === 'auto_signout' || k === 'denied' || k === 'download' || k === 'view') return a.summary || AK[k][0];
    var what = '';
    if (a.area === 'trips') what = 'Trip ' + tripIdent(r) + (k !== 'edit' ? ' · Pilot 1 ' + pname(r.pilot1_id) + (r.pilot2_id ? ', Pilot 2 ' + pname(r.pilot2_id) : '') : '');
    else if (a.area === 'trip_charges') {
      var tr = d.trip; if (!tr && all) { var m = all.filter(function (x) { return x.area === 'trips' && x.details && x.details.row && String(x.details.row.id) === String(r.trip_id); })[0]; tr = m && m.details.row; }
      what = 'Charging ' + Number(r.units) + ' kWh at ' + ((ST(r.station_id) || {}).name || 'station') + (tr ? ' · trip ' + tripIdent(tr) : ' · trip #' + r.trip_id);
    }
    else if (a.area === 'pilots') what = 'Pilot ' + (r.full_name || '') + (k === 'add' && r.phone ? ' · ' + r.phone : '');
    else if (a.area === 'coaches') what = 'Coach ' + (r.reg_no || '');
    else if (a.area === 'services') what = 'Service ' + (r.code || '') + (k === 'add' ? ' · ' + hhmm(r.dep_time) + ' ' + r.origin + ' → ' + r.destination : '');
    else if (a.area === 'charging_stations') what = 'Charging station ' + (r.name || '');
    else if (a.area === 'station_prices') what = 'Unit price ' + rate2(r.price) + ' per kWh at ' + ((ST(r.station_id) || {}).name || 'station') + ' with effect from ' + (r.from_date ? fmt(r.from_date, false, true) : '');
    else if (a.area === 'toll_daily') what = 'Tolls (wallet debit) ' + rate2(r.amount) + ' for ' + (r.on_date ? fmt(r.on_date, true, true) : '');
    else if (a.area === 'pl_rates') what = (r.kind === 'maint' ? 'Vehicle Maintenance ' + rate2(r.value) + ' per km' : (r.kind === 'gst' ? 'GST ' : 'Booking commission ') + r.value + '%') + ' with effect from ' + (r.from_date ? fmt(r.from_date, false, true) : '');
    else if (a.area === 'fleet_expenses') what = 'Expense ' + rate2(r.amount) + ' · ' + ((HD(r.head_id) || {}).name || 'head') + (r.on_date ? ' · ' + fmt(r.on_date, false, true) : '');
    else if (a.area === 'expense_heads') what = 'Expense head ' + (r.name || '');
    else if (a.area === 'coach_loans') what = 'Loan ' + (r.lender && r.lender !== '—' ? r.lender + ' ' : '') + rup(r.amount) + (r.rate_pct != null ? ' at ' + r.rate_pct + '%' : '') + (r.months ? ' for ' + r.months + ' months' : '');
    else if (a.area === 'loan_emis') what = 'EMI ' + (r.due_date ? fmt(r.due_date, false, true) : '') + ' · interest ' + rate2(r.interest) + ', principal ' + rate2(r.principal);
    else if (a.area === 'amenity_rates') what = 'Amenity budget ' + rate2(r.rate) + ' per passenger with effect from ' + (r.from_date ? fmt(r.from_date, false, true) : '');
    else if (a.area === 'pilot_staff') what = 'Sign-in access for ' + (r.email || '') + (k === 'add' ? ' as ' + roleName(r.role) : '');
    else if (a.area === 'pay_settings') what = 'Pay day';
    else if (a.area === 'pilot_adjustments') what = (Number(r.amount) < 0 ? 'Deduction ' : 'Bonus ') + inr(r.amount) + ' for ' + pname(r.pilot_id) + ' · ' + (r.reason || '') + (r.on_date ? ' · ' + fmt(r.on_date, false, true) : '');
    else if (a.area === 'pilot_documents') what = 'Document for ' + pname(r.pilot_id);
    else if (a.area === 'pilot_doc_types') what = 'Document type ' + (r.name || '');
    else if (a.area === 'pilot_suggestions') {
      what = 'Suggestion #' + (a.row_ref || '') + ' "' + (r.title || '') + '"';
      if (k === 'edit') { var so = (d.old || {}).status, sn = r.status, dw = d.old || {};
        var words = ['title', 'details', 'kind'].filter(function (f) { return f in dw; }).map(function (f) { return f === 'kind' ? 'Type: ' + (SGK[dw.kind] || dw.kind) + ' → ' + (SGK[r.kind] || r.kind) : (f === 'title' ? 'Title' : 'Details') + ' was "' + (dw[f] || '—') + '"'; });
        if (words.length && !(so && so !== sn)) return what + ' — words edited · ' + words.join('; ');
        return what + ' — ' + (so && so !== sn ? ((SGS[so] || [so])[0] + ' → ' + (SGS[sn] || [sn])[0]) : 'updated') + (r.reason && sn !== 'pending' && (so !== sn || 'reason' in (d.old || {})) && sn !== 'executed' ? ' · Reason: ' + r.reason : ''); }
    }
    else if (a.area === 'pilot_suggestion_votes') { var sv = (Number(r.vote) > 0 ? 'Thumbs up' : 'Thumbs down') + ' on suggestion #' + (r.suggestion_id || '');
      return k === 'add' ? sv : k === 'delete' ? 'Took back ' + sv.charAt(0).toLowerCase() + sv.slice(1) : 'Changed vote to ' + sv.charAt(0).toLowerCase() + sv.slice(1); }
    else if (a.area === 'pilot_events') what = 'Calendar task "' + (r.title || '') + '" · ' + (r.on_date ? fmt(r.on_date, true, true) : '');
    else what = areaName(a.area) + ' #' + (a.row_ref || '');
    if (k === 'edit') {
      var ch = Object.keys(d.old || {}).filter(function (x) { return x !== 'id' && x !== 'updated_name'; }).map(function (x) { return (FIELD[x] || AFIELD[x] || x) + ': ' + aval(x, d.old[x]) + ' → ' + aval(x, r[x]); });
      if (a.area === 'pilot_staff' && ch.length === 1 && 'active' in (d.old || {})) return (r.active ? 'Restored ' : 'Removed ') + 'sign-in access for ' + r.email;
      return what + (ch.length ? ' — ' + ch.join('; ') : '');
    }
    return what;
  }
  function vActivity() {
    var A = S.al || (S.al = { from: weekStart(today()), to: addDays(weekStart(today()), 6), who: [], kind: [], area: [], show: 100 });
    return fresh(qAll(function () { return sb.from('pilot_activity').select('*').gte('at', istIso(A.from)).lte('at', istIso(A.to, true)).order('at', { ascending: false }).order('id', { ascending: false }); })).then(function (all) {
      var nameOf = {}; S.staff.forEach(function (s) { nameOf[s.email] = s.full_name || ''; });
      var emails = {}; S.staff.forEach(function (s) { emails[s.email] = 1; }); all.forEach(function (a) { if (a.email) emails[a.email] = 1; }); A.who.forEach(function (e) { emails[e] = 1; });
      var people = Object.keys(emails).sort().map(function (e) { return { id: e, label: (nameOf[e] ? nameOf[e] + ' · ' : '') + e }; });
      var kinds = Object.keys(AK).map(function (k) { return { id: k, label: AK[k][0] }; });
      var areas = {}; all.forEach(function (a) { if (a.area) areas[a.area === 'signin' ? 'auth' : a.area] = 1; }); A.area.forEach(function (x) { areas[x] = 1; }); // chosen sections stay in the list even on days without them
      var areaList = Object.keys(areas).sort(function (x, y) { return areaName(x).localeCompare(areaName(y)); }).map(function (x) { return { id: x, label: areaName(x) }; });
      var list = all.filter(function (a) {
        return (!A.who.length || A.who.indexOf(a.email) >= 0) && (!A.kind.length || A.kind.indexOf(a.kind) >= 0) && (!A.area.length || A.area.indexOf(a.area === 'signin' ? 'auth' : a.area) >= 0);
      });
      var cnt = function (f) { return list.filter(f).length; };
      var nIn = cnt(function (a) { return a.kind === 'signin'; }), nDl = cnt(function (a) { return a.kind === 'download' || a.kind === 'view'; }), nCh = cnt(function (a) { return a.kind === 'add' || a.kind === 'edit' || a.kind === 'delete'; });
      var act = {}; list.forEach(function (a) { if (a.email && a.kind !== 'denied') act[a.email] = 1; });
      var filtered = A.who.length || A.kind.length || A.area.length;
      var shown = list.slice(0, A.show);
      var lastDay = '';
      var rowsH = shown.map(function (a) {
        var t = istParts(a.at), dev = deviceName(a.device), hd = '';
        if (t.date !== lastDay) { lastDay = t.date; var nDay = list.filter(function (x) { return istParts(x.at).date === t.date; }).length; hd = '<tr class="alday"><td colspan="4">' + esc(t.day) + ' · ' + nDay + ' entr' + (nDay === 1 ? 'y' : 'ies') + '</td></tr>'; }
        return hd + '<tr><td class="alt">' + esc(t.time) + '</td><td class="alw"><b>' + esc(nameOf[a.email] || a.email || '—') + '</b>' + (nameOf[a.email] ? '<div class="sub">' + esc(a.email) + '</div>' : '') + (a.role ? '<div class="sub">' + esc(roleName(a.role)) + '</div>' : '') + '</td>' +
          '<td><span class="tag ' + (AK[a.kind] || ['', 't-grey'])[1] + '">' + esc((AK[a.kind] || [a.kind])[0]) + '</span>' + (a.area && a.area !== 'auth' && a.area !== 'signin' ? '<div class="sub">' + esc(areaName(a.area)) + '</div>' : '') + '</td>' +
          '<td class="ald">' + esc(actText(a, all)) + (dev || a.ip ? '<div class="sub">' + esc(dev) + (a.ip ? (dev ? ' · ' : '') + 'IP ' + esc(a.ip) : '') + '</div>' : '') + '</td></tr>';
      }).join('');
      var h = '<div class="row"><h2>Activity Log</h2><span class="sp"></span><button class="btn g" id="al-dl"' + (list.length ? '' : ' disabled') + '>Download Excel</button><button class="btn" id="al-pdf"' + (list.length ? '' : ' disabled') + '>Download PDF</button></div>' +
        '<p class="sub" style="margin:-6px 0 12px">Who signed in, what they downloaded and what they added, edited or deleted. Times are India time (IST). Only Admins can see this page, and entries can never be changed or deleted. Entries older than 90 days are removed automatically.</p>' +
        rangeBar('al', A.from, A.to) +
        '<div class="row" style="margin-top:10px">' + msel('alw', people, A.who, function (x) { return x.label; }, 'Everyone', 'people') + msel('alk', kinds, A.kind, function (x) { return x.label; }, 'All activity', 'types') +
        msel('ala', areaList, A.area, function (x) { return x.label; }, 'All sections', 'sections') + (filtered ? '<button class="linkbtn" id="al-clear">Clear filters</button>' : '') + '</div>' +
        '<div class="grid k4">' + kpi(nIn, 'Sign-ins') + kpi(nDl, 'Downloads') + kpi(nCh, 'Data changes') + kpi(Object.keys(act).length, 'People active') + '</div>' +
        (list.length ? '<div class="card"><div class="scroll"><table class="altab"><tr><th>Time (IST)</th><th>Who</th><th>Activity</th><th>Details · device</th></tr>' + rowsH + '</table></div>' +
          (list.length > shown.length ? '<div class="row" style="margin:12px 0 0"><span class="sub">Showing ' + shown.length + ' of ' + list.length + '</span><button class="btn g sm" id="al-more">Show more</button></div>' : '') + '</div>'
          : '<div class="card"><p class="empty">No activity ' + (filtered ? 'matches these filters' : 'in these dates') + '.</p></div>') +
        (all.length >= 5000 ? '<p class="warn">Only the latest 5,000 entries in these dates are shown. Pick fewer days to see the rest.</p>' : '');
      main.innerHTML = h;
      bindRange('al', function (f, t) { A.from = f; A.to = t; A.show = 100; });
      bindMsel('alw', function (v) { A.who = v; A.show = 100; route_(); });
      bindMsel('alk', function (v) { A.kind = v; A.show = 100; route_(); });
      bindMsel('ala', function (v) { A.area = v; A.show = 100; route_(); });
      if ($('al-clear')) $('al-clear').onclick = function () { A.who = []; A.kind = []; A.area = []; route_(); };
      if ($('al-more')) $('al-more').onclick = function () { A.show += 200; route_(); };
      var flt = dlFilters('al').filters;
      $('al-dl').onclick = function () {
        var out = [['EVGO Activity Log · ' + rangeLabel(A.from, A.to) + (flt.length ? ' · ' + flt.join(' · ') : '')], ['Generated on ' + genStamp() + ' by ' + S.email], [],
          ['Date (IST)', 'Time (IST)', 'Email', 'Name', 'Role', 'Activity', 'Section', 'Details', 'Device', 'Browser details', 'IP address']];
        list.forEach(function (a) { var t = istParts(a.at); out.push([t.date, t.time, a.email || '', nameOf[a.email] || '', a.role ? roleName(a.role) : '', (AK[a.kind] || [a.kind])[0], a.area && a.area !== 'auth' && a.area !== 'signin' ? areaName(a.area) : '', actText(a, all), deviceName(a.device), a.device || '', a.ip || '']); });
        csv('EVGO-activity-log-' + A.from + '-to-' + A.to + '.csv', out);
      };
      $('al-pdf').onclick = function () {
        openPdf(function (w, logo) {
          var nd = Math.round((parse(A.to) - parse(A.from)) / 864e5) + 1, ld = '';
          var body = pdfTop(logo, 'Activity Log', rangeLabel(A.from, A.to) + ' (' + nd + ' day' + (nd > 1 ? 's' : '') + ')' + (flt.length ? ' · Filtered' : ''), [['Generated on', genStamp()], ['Prepared by', S.email]]) +
            (flt.length ? '<p class="m" style="margin:10px 0 0">' + esc(flt.join(' · ')) + '</p>' : '') +
            '<div class="kp"><div><span>Entries</span><b>' + list.length + '</b><i>in these dates</i></div><div><span>Sign-ins</span><b>' + nIn + '</b><i>' + Object.keys(act).length + ' people active</i></div><div><span>Downloads</span><b>' + nDl + '</b><i>Excel, PDF, documents</i></div><div><span>Data changes</span><b>' + nCh + '</b><i>added, edited, deleted</i></div></div>' +
            '<h2>Activity</h2><table class="t trr"><tr><th>Time (IST)</th><th>Who</th><th>Activity</th><th>Details</th><th>Device</th></tr>' + list.map(function (a) {
              var t = istParts(a.at), hd = '';
              if (t.date !== ld) { ld = t.date; hd = '<tr class="dy"><td colspan="5">' + esc(t.day) + '</td></tr>'; }
              return hd + '<tr><td class="nw">' + esc(t.time) + '</td><td>' + esc(nameOf[a.email] || a.email || '') + (a.role ? '<div class="m">' + esc(roleName(a.role)) + '</div>' : '') + '</td><td class="nw">' + esc((AK[a.kind] || [a.kind])[0]) + (a.area && a.area !== 'auth' && a.area !== 'signin' ? '<div class="m">' + esc(areaName(a.area)) + '</div>' : '') + '</td><td>' + esc(actText(a, all)) + '</td><td>' + esc(deviceName(a.device)) + (a.ip ? '<div class="m">' + esc(a.ip) + '</div>' : '') + '</td></tr>';
            }).join('') + '</table>';
          pdfOut(w, 'EVGO Activity Log ' + A.from + ' to ' + A.to, body);
        });
      };
    }, function (e) {
      if (/pilot_activity|schema cache|does not exist/i.test(String(e && e.message || e))) { main.innerHTML = '<div class="card"><h2>Activity Log</h2><p class="warn">The activity log needs one setup step: run the latest pilots.sql in Supabase (section 12), then refresh this page.</p></div>'; return; }
      throw e;
    });
  }

  // ---------- boot ----------
  sb.auth.getSession().then(function (r) {
    var s = r && r.data && r.data.session, last = idleGet();
    // A sign-in left idle (for example the browser was closed) for over 30 minutes is not reused.
    if (s && last && Date.now() - last >= IDLE_MS) { idleStop(); logAct('auto_signout', 'auth', 'Signed out automatically on this device: portal was left without activity for over 30 minutes').then(function () { return signOutHere(); }).then(null, function () {}).then(function () { showLogin(); $('err-email').textContent = 'You were signed out after 30 minutes without activity. Enter your email to sign in again.'; }); return; }
    if (s) start(s); else showLogin();
  }, showLogin);
})();
