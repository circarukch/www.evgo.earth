// Hire page: "Share your requirement" form (staff buses, school buses, trucks).
// Sends it to the Supabase Edge Function "enquiry" as division "hire",
// which saves it in public.enquiries and emails EVGO.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var form = $('hire-form');
  if (!form) return;
  var cfg = window.EVGO_DOCS || {};

  // Mobile number with the shared country code picker (assets/phone-picker.js).
  var phone = window.EVGOPhone.attach($('hire-phone'));
  function cleanPhone(v) { return phone.clean(v); }

  function err(msg, el) {
    $('hire-error').textContent = msg || '';
    form.querySelectorAll('.is-invalid').forEach(function (x) { x.classList.remove('is-invalid'); });
    if (el) { el.classList.add('is-invalid'); el.focus(); }
    return false;
  }

  // What they need: one shared set of questions for every kind of hire.
  var TYPES = {
    corporate: 'Corporate staff buses',
    school: 'School buses',
    cargo: 'Trucks for cargo movement',
    special: 'Special purpose vehicles',
    other: 'Hire: more than one, or something else'
  };
  var typeSel = $('hire-type');
  typeSel.addEventListener('change', function () { err(); });


  // Budget calculator. Per day: energy (km x battery kWh / range km x unit cost)
  // + driver salary & maintenance (fixed per day + per km) + EMI (monthly EMI / 30).
  // Tollgate and amenities are extra. Estimate only, excluding GST.
  var UNIT_COST = 25;        // ₹ per kWh
  var OPS_PER_DAY = 3200;    // ₹ driver salary & maintenance, per day
  var OPS_PER_KM = 5;        // ₹ per km
  var EMI_DAYS = 30;         // monthly EMI spread over 30 days
  var VEHICLES = [
    { id: 'corporate', name: 'Staff bus', size: '9 m', kwh: 184, range: 140, emiMonth: 252000 },
    { id: 'school', name: 'School bus', size: '9 m', kwh: 129, range: 100, emiMonth: 157500 },
    { id: 'special', name: 'Special purpose vehicle', size: '5 m', kwh: 32.5, range: 80, emiMonth: 84000 }
  ];
  var hb = $('hb');
  if (hb) {
    var rupee = function (n) { return '₹' + Math.round(n).toLocaleString('en-IN'); };
    var num = function (n, d) { return Number(n.toFixed(d || 0)).toLocaleString('en-IN'); };
    var vWrap = $('hb-vehicles'), kmIn = $('hb-km'), kmRange = $('hb-km-range'), daysIn = $('hb-days');
    VEHICLES.forEach(function (v, i) {
      var l = document.createElement('label');
      l.className = 'hb-veh';
      l.innerHTML = '<input type="radio" name="hb-veh" value="' + v.id + '"' + (i ? '' : ' checked') + '>' +
        '<span><b>' + v.name + '</b><small>' + v.size + ', ' + v.kwh + ' kWh, up to ' + v.range + ' km a day</small></span>';
      vWrap.appendChild(l);
    });
    var cur = VEHICLES[0], last = null;
    function clampKm(v) { v = Math.round(Number(v) || 0); return Math.min(cur.range, Math.max(1, v)); }
    function clampDays(v) { v = Math.round(Number(v) || 0); return Math.min(365, Math.max(1, v)); }
    function render(commit) {
      var km = clampKm(kmIn.value), days = clampDays(daysIn.value);
      if (commit) { kmIn.value = km; daysIn.value = days; }
      kmRange.value = km;
      var kwh = km * cur.kwh / cur.range;
      var energy = kwh * UNIT_COST;
      var ops = OPS_PER_DAY + OPS_PER_KM * km;
      var emi = cur.emiMonth / EMI_DAYS;
      var day = energy + ops + emi;
      $('hb-energy').textContent = rupee(energy);
      $('hb-energy-note').textContent = num(kwh, 1) + ' units at ₹' + UNIT_COST + ' a unit';
      $('hb-ops').textContent = rupee(ops);
      $('hb-emi').textContent = rupee(emi);
      $('hb-day').textContent = rupee(day);
      $('hb-total-label').textContent = 'Total for ' + days + (days === 1 ? ' day' : ' days');
      $('hb-total').textContent = rupee(day * days);
      hb.querySelectorAll('.hb-chips button').forEach(function (b) { b.classList.toggle('is-on', Number(b.dataset.days) === days); });
      last = cur.name + ', ' + km + ' km a day, ' + days + (days === 1 ? ' day' : ' days') + ': about ' + rupee(day) + ' a day, ' + rupee(day * days) + ' in all (excl. GST, tolls and amenities extra)';
    }
    vWrap.addEventListener('change', function (e) {
      cur = VEHICLES.filter(function (v) { return v.id === e.target.value; })[0] || VEHICLES[0];
      kmRange.max = kmIn.max = cur.range;
      kmIn.value = cur.range;
      $('hb-km-hint').textContent = 'Up to ' + cur.range + ' km a day, the full range of this vehicle on one charge.';
      render(true);
    });
    kmRange.addEventListener('input', function () { kmIn.value = kmRange.value; render(); });
    kmIn.addEventListener('input', function () { if (kmIn.value !== '') render(); });
    kmIn.addEventListener('change', function () { render(true); });
    daysIn.addEventListener('input', function () { if (daysIn.value !== '') render(); });
    daysIn.addEventListener('change', function () { render(true); });
    hb.querySelectorAll('.hb-chips button').forEach(function (b) {
      b.addEventListener('click', function () { daysIn.value = b.dataset.days; render(true); });
    });
    // "Get a quote for this": pick the vehicle in the form and send the estimate along with it.
    $('hb-quote').addEventListener('click', function () {
      typeSel.value = cur.id;
      $('hire-budget').value = last || '';
      err();
    });
    render(true);
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var t = typeSel.value;
    var org = $('hire-org').value.trim();
    var name = $('hire-name').value.trim();
    var email = $('hire-email').value.trim().toLowerCase();
    var phone = cleanPhone($('hire-phone').value);
    if (!TYPES[t]) return err('Please choose what you need.', typeSel);
    if (org.length < 2) return err('Please enter your company, school or organisation.', $('hire-org'));
    if (name.length < 2) return err('Please enter your full name.', $('hire-name'));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return err('Please enter a valid email address.', $('hire-email'));
    if (!phone) return err('Please enter a valid mobile number.', $('hire-phone'));
    if (!$('hire-consent').checked) return err('Please tick the box so we can contact you.', $('hire-consent'));
    err();

    var details = [];
    form.querySelectorAll('[data-q]').forEach(function (f) {
      var v = (f.value || '').trim();
      if (v) details.push([f.getAttribute('data-q'), v]);
    });
    var role = $('hire-role').value.trim();
    if (role) details.push(['Role', role]);
    var payload = {
      division: 'hire',
      topic: TYPES[t],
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
