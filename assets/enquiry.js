// Enquiry form: division picker, per-division fields, and sending to the
// Supabase Edge Function "enquiry", which saves the enquiry and emails it.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var form = $('enq-form');
  if (!form) return;
  var cfg = window.EVGO_DOCS || {};
  var division = $('enq-division'), energy = $('enq-energy');
  var NAMES = { mobility: 'Mobility', energy: 'Energy', hospitality: 'Hospitality', manufacturing: 'Manufacturing' };

  function showDivision(v) {
    form.querySelectorAll('.enq-group').forEach(function (g) { g.hidden = g.dataset.division !== v; });
    $('enq-common').hidden = !v;
    err();
  }
  function showEnergy(v) {
    form.querySelectorAll('.enq-sub').forEach(function (g) { g.hidden = g.dataset.sub !== v; });
  }
  division.addEventListener('change', function () { showDivision(division.value); });
  energy.addEventListener('change', function () { showEnergy(energy.value); });
  document.querySelectorAll('[data-enq]').forEach(function (a) {
    a.addEventListener('click', function () { division.value = a.dataset.enq; showDivision(division.value); });
  });

  // Country code picker (defaults to India), same as the Download Center
  function flag(iso) { return iso.replace(/./g, function (c) { return String.fromCodePoint(127397 + c.charCodeAt(0)); }); }
  var cc = $('enq-cc');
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
    $('enq-cc-show').textContent = flag(cc.value) + ' +' + ccDial();
    $('enq-phone').placeholder = cc.value === 'IN' ? '98765 43210' : 'Mobile number';
  }
  cc.addEventListener('change', ccShow); ccShow();
  function cleanPhone(v) {
    var d = String(v || '').replace(/\D/g, '');
    var dial = ccDial();
    if (d.indexOf('00' + dial) === 0) d = d.slice(2 + dial.length);
    else if (d.length >= 11 && d.indexOf(dial) === 0 && d.length - dial.length >= 7) d = d.slice(dial.length);
    d = d.replace(/^0+/, '');
    return (d.length >= 6 && d.length + dial.length <= 15) ? '+' + dial + d : null;
  }

  function err(msg, el) {
    $('enq-error').textContent = msg || '';
    form.querySelectorAll('.is-invalid').forEach(function (x) { x.classList.remove('is-invalid'); });
    if (el) { el.classList.add('is-invalid'); el.focus(); }
    return false;
  }
  function labelOf(field) {
    var s = field.querySelector(':scope > span');
    if (!s) return '';
    var t = s.cloneNode(true); t.querySelectorAll('em').forEach(function (e) { e.remove(); });
    return t.textContent.trim();
  }
  function isShown(el) { return !el.closest('[hidden]'); }

  // Collect the visible division-specific answers as [label, value] pairs
  function details(v) {
    var out = [], bad = null;
    var group = form.querySelector('.enq-group[data-division="' + v + '"]');
    group.querySelectorAll('.field').forEach(function (f) {
      if (!isShown(f) || f.contains(energy)) return;
      var ctrls = f.querySelectorAll('input, select, textarea');
      var val = Array.prototype.map.call(ctrls, function (c) { return c.value.trim(); }).filter(Boolean).join(' ');
      // A number with no value leaves only the unit (e.g. land area); treat as empty
      if (ctrls.length > 1 && !ctrls[0].value.trim()) val = '';
      if (!val && ctrls[0].required && !bad) bad = ctrls[0];
      if (val) out.push([labelOf(f), val.slice(0, 300)]);
    });
    return { list: out, bad: bad };
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var v = division.value;
    if (!v) return err('Please choose a division.', division);
    var d = details(v);
    if (d.bad) return err('Please fill in “' + labelOf(d.bad.closest('.field')) + '”.', d.bad);
    var name = $('enq-name').value.trim();
    var email = $('enq-email').value.trim().toLowerCase();
    var phone = cleanPhone($('enq-phone').value);
    if (name.length < 2) return err('Please enter your full name.', $('enq-name'));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return err('Please enter a valid email address.', $('enq-email'));
    if (!phone) return err('Please enter a valid mobile number.', $('enq-phone'));
    if (!$('enq-consent').checked) return err('Please tick the box so we can contact you.', $('enq-consent'));
    err();

    var payload = {
      division: v,
      topic: v === 'energy' ? energy.options[energy.selectedIndex].text : '',
      details: d.list,
      name: name, email: email, phone: phone,
      company: $('enq-company').value.trim(),
      message: $('enq-message').value.trim(),
      website: $('enq-website').value, // honeypot, must stay empty
      page: location.href.split('#')[0]
    };
    var btn = $('enq-send');
    btn.disabled = true; btn.dataset.label = btn.textContent; btn.textContent = 'Sending…';
    fetch(cfg.supabaseUrl + '/functions/v1/enquiry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseAnonKey },
      body: JSON.stringify(payload)
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        if (!res.ok || !res.j.ok) throw new Error(res.j.error || 'failed');
        form.querySelectorAll('.enq-group, #enq-common, #enq-div-field').forEach(function (x) { x.hidden = true; });
        $('enq-done-div').textContent = NAMES[v];
        $('enq-done').hidden = false;
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      })
      .catch(function (ex) {
        var m = ex && ex.message && ex.message !== 'failed' && ex.message.length < 160 ? ex.message + ' ' : '';
        err(m + 'Sorry, the enquiry could not be sent. Please try again, or WhatsApp us on +91 77468 77468.');
      })
      .then(function () { btn.disabled = false; btn.textContent = btn.dataset.label; });
  });
})();
