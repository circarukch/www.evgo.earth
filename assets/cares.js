// EVGO Cares: "Post your idea" form. Sends the idea to the Supabase Edge
// Function "enquiry" as division "cares", which saves it and emails EVGO.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var form = $('idea-form');
  if (!form) return;
  var cfg = window.EVGO_DOCS || {};

  // Mobile number with the shared country code picker (assets/phone-picker.js).
  var phone = window.EVGOPhone.attach($('idea-phone'));
  function cleanPhone(v) { return phone.clean(v); }

  function err(msg, el) {
    $('idea-error').textContent = msg || '';
    form.querySelectorAll('.is-invalid').forEach(function (x) { x.classList.remove('is-invalid'); });
    if (el) { el.classList.add('is-invalid'); el.focus(); }
    return false;
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var title = $('idea-title').value.trim();
    var text = $('idea-text').value.trim();
    var name = $('idea-name').value.trim();
    var email = $('idea-email').value.trim().toLowerCase();
    var phone = cleanPhone($('idea-phone').value);
    if (title.length < 3) return err('Please describe your idea in a line.', $('idea-title'));
    if (text.length < 10) return err('Please tell us a little more about your idea.', $('idea-text'));
    if (name.length < 2) return err('Please enter your full name.', $('idea-name'));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return err('Please enter a valid email address.', $('idea-email'));
    if (!phone) return err('Please enter a valid mobile number.', $('idea-phone'));
    if (!$('idea-consent').checked) return err('Please tick the box so we can contact you.', $('idea-consent'));
    err();

    var who = $('idea-who').value.trim();
    var payload = {
      division: 'cares',
      topic: title,
      details: who ? [['Who it will benefit', who]] : [],
      name: name, email: email, phone: phone,
      company: $('idea-org').value.trim(),
      message: text,
      website: $('idea-website').value, // honeypot, must stay empty
      page: location.href.split('#')[0]
    };
    var btn = $('idea-send');
    btn.disabled = true; btn.dataset.label = btn.textContent; btn.textContent = 'Sending…';
    fetch(cfg.supabaseUrl + '/functions/v1/enquiry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseAnonKey },
      body: JSON.stringify(payload)
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        if (!res.ok || !res.j.ok) throw new Error(res.j.error || 'failed');
        $('idea-fields').hidden = true;
        $('idea-done').hidden = false;
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      })
      .catch(function () {
        err('Sorry, your idea could not be sent. Please try again, or email it to ukch@evgo.earth.');
      })
      .then(function () { btn.disabled = false; btn.textContent = btn.dataset.label; });
  });
})();
