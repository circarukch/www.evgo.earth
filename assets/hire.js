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
