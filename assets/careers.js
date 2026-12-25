// Careers page: draws the openings (assets/careers-openings.js) and sends the application
// form with its attachments to the Supabase Edge Function "careers", which stores the files
// privately, saves the application and emails it to EVGO.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var form = $('job-form');
  if (!form) return;
  var cfg = window.EVGO_DOCS || {};
  var OPENINGS = window.EVGO_OPENINGS || [];
  var GENERAL = 'General application';
  var MB = 1024 * 1024, MAX_FILE = 5 * MB, MAX_OTHER = 5, MAX_TOTAL = 15 * MB;
  var TYPES = /\.(pdf|docx?|jpe?g|png)$/i;
  var position = $('job-position');

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function opt(value, text) { var o = el('option', '', text); o.value = value; return o; }

  // Openings
  function list(title, items) {
    var d = el('div'), ul = el('ul', 'hire-list');
    d.appendChild(el('h4', '', title));
    items.forEach(function (t) { ul.appendChild(el('li', '', t)); });
    d.appendChild(ul);
    return d;
  }
  position.appendChild(opt('', 'Choose a position'));
  OPENINGS.forEach(function (o) {
    position.appendChild(opt(o.id, o.title + ', ' + o.place));
    var job = el('details', 'card job'), sum = el('summary'), left = el('div'), h = el('h3', '', o.title);
    var meta = el('p', 'job-meta');
    meta.appendChild(el('b', '', o.team));
    meta.appendChild(document.createTextNode(' · ' + o.place + ' · ' + o.count + (o.count === 1 ? ' opening' : ' openings')));
    left.appendChild(h); left.appendChild(meta);
    sum.appendChild(left); job.appendChild(sum);
    job.open = OPENINGS.length === 1;
    var body = el('div', 'job-body'), cols = el('div', 'job-cols');
    body.appendChild(el('p', '', o.about));
    cols.appendChild(list('What you will do', o.doing));
    cols.appendChild(list('What we look for', o.need));
    body.appendChild(cols);
    var a = el('a', 'btn', 'Apply for this job');
    a.href = '#apply'; a.dataset.job = o.id;
    body.appendChild(a); job.appendChild(body);
    $('jobs').appendChild(job);
  });
  position.appendChild(opt('general', GENERAL));
  if (!OPENINGS.length) $('jobs-other').textContent = 'No open positions right now';

  // Extra questions that belong to one opening
  function current() { return OPENINGS.filter(function (o) { return o.id === position.value; })[0]; }
  function showAsk() {
    var box = $('job-ask'), o = current();
    box.textContent = '';
    ((o && o.ask) || []).forEach(function (q) {
      var f = el('label', 'field'), c;
      f.appendChild(el('span', '', q.label));
      if (q.options) {
        c = el('select');
        c.appendChild(opt('', 'Choose'));
        q.options.forEach(function (t) { c.appendChild(opt(t, t)); });
      } else { c = el('input'); c.type = 'text'; c.maxLength = 200; c.placeholder = q.hint || ''; }
      c.dataset.ask = q.label;
      f.appendChild(c); box.appendChild(f);
    });
  }
  position.addEventListener('change', showAsk);
  document.addEventListener('click', function (e) {
    var a = e.target.closest('[data-job]');
    if (!a) return;
    position.value = a.dataset.job || 'general';
    showAsk();
  });

  var phone = window.EVGOPhone.attach($('job-phone'));

  function err(msg, node) {
    $('job-error').textContent = msg || '';
    form.querySelectorAll('.is-invalid').forEach(function (x) { x.classList.remove('is-invalid'); });
    if (node) { (node.closest('.file-drop') || node).classList.add('is-invalid'); node.focus(); }
    return false;
  }

  // Attachments. The chosen files are kept here, so people can add in steps and remove one.
  function size(b) { return b < MB ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / MB).toFixed(1) + ' MB'; }
  function picker(id, max) {
    var input = $(id), drop = $(id + '-drop'), ul = $(id + '-list'), files = [];
    function draw() {
      ul.textContent = '';
      files.forEach(function (f, i) {
        var li = el('li'), x = el('button', '', '✕');
        li.appendChild(el('span', '', f.name));
        li.appendChild(el('small', '', size(f.size)));
        x.type = 'button'; x.setAttribute('aria-label', 'Remove ' + f.name);
        x.addEventListener('click', function () { files.splice(i, 1); draw(); input.focus(); });
        li.appendChild(x); ul.appendChild(li);
      });
    }
    function add(chosen) {
      var problem = '';
      Array.prototype.forEach.call(chosen, function (f) {
        if (!TYPES.test(f.name)) problem = '“' + f.name + '” cannot be attached. Please use PDF, Word, JPG or PNG.';
        else if (!f.size) problem = '“' + f.name + '” is empty. Please choose another file.';
        else if (f.size > MAX_FILE) problem = '“' + f.name + '” is larger than 5 MB. Please choose a smaller file.';
        else if (max === 1) files = [f];
        else if (files.some(function (g) { return g.name === f.name && g.size === f.size; })) return;
        else if (files.length >= max) problem = 'You can attach up to ' + max + ' other files.';
        else files.push(f);
      });
      draw();
      err(problem, problem ? input : null);
    }
    input.addEventListener('change', function () { add(input.files); input.value = ''; });
    ['dragenter', 'dragover'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('is-over'); }); });
    ['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove('is-over'); }); });
    drop.addEventListener('drop', function (e) { add(e.dataTransfer.files); });
    return { input: input, get: function () { return files; } };
  }
  var resume = picker('job-resume', 1), others = picker('job-files', MAX_OTHER);

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('job-name').value.trim(), email = $('job-email').value.trim().toLowerCase();
    var mobile = phone.clean($('job-phone').value), city = $('job-city').value.trim();
    var asks = Array.prototype.slice.call($('job-ask').querySelectorAll('[data-ask]'));
    var missing = asks.filter(function (c) { return !c.value.trim(); })[0];
    var all = resume.get().concat(others.get());
    if (!position.value) return err('Please choose a position.', position);
    if (name.length < 2) return err('Please enter your full name.', $('job-name'));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return err('Please enter a valid email address.', $('job-email'));
    if (!mobile) return err('Please enter a valid mobile number.', $('job-phone'));
    if (city.length < 2) return err('Please enter your current city or town.', $('job-city'));
    if (!$('job-exp').value) return err('Please choose your work experience.', $('job-exp'));
    if (missing) return err('Please answer “' + missing.dataset.ask + '”.', missing);
    if (!resume.get().length) return err('Please attach your resume.', resume.input);
    if (all.reduce(function (n, f) { return n + f.size; }, 0) > MAX_TOTAL) return err('Your files add up to more than 15 MB. Please remove one or use smaller files.', others.input);
    if (!$('job-consent').checked) return err('Please tick the box so we can consider your application.', $('job-consent'));
    err();

    var o = current(), title = o ? o.title + ', ' + o.place : GENERAL;
    var details = asks.map(function (c) { return [c.dataset.ask, c.value.trim()]; });
    if ($('job-join').value) details.push(['Can join', $('job-join').value]);
    var data = new FormData();
    data.append('application', JSON.stringify({
      position: title, name: name, email: email, phone: mobile, city: city,
      experience: $('job-exp').value, details: details, message: $('job-message').value.trim(),
      website: $('job-website').value // honeypot, must stay empty
    }));
    resume.get().forEach(function (f) { data.append('resume', f, f.name); });
    others.get().forEach(function (f) { data.append('files', f, f.name); });

    var btn = $('job-send');
    btn.disabled = true; btn.dataset.label = btn.textContent; btn.textContent = 'Sending your application…';
    fetch(cfg.supabaseUrl + '/functions/v1/careers', { method: 'POST', headers: { apikey: cfg.supabaseAnonKey }, body: data })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        if (!res.ok || !res.j.ok) { var x = new Error('failed'); x.say = res.j.error; throw x; }
        $('job-done-name').textContent = name;
        $('job-done-position').textContent = title;
        $('job-fields').hidden = true;
        $('job-done').hidden = false;
        $('job-done').focus({ preventScroll: true });
        form.scrollIntoView({ behavior: 'smooth', block: 'center' });
      })
      .catch(function (x) {
        err(x.say || 'Sorry, your application could not be sent. Please try again, or email your resume to ukch@evgo.earth.');
      })
      .then(function () { btn.disabled = false; btn.textContent = btn.dataset.label; });
  });
})();
