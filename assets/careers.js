// Careers page: fills the positions list (assets/careers-openings.js) and sends the application
// form, which doubles as the applicant's resume, with its attachments to the Supabase Edge Function "careers", which stores the files
// privately, saves the application and emails it to EVGO.
// Steps: fill in > check the details > sent. An application can then be corrected with "Edit application"
// or with the private link emailed to the applicant (careers.html#edit=...); both update the same application.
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
  var position = $('job-position'), errorBox = $('job-error');

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function opt(value, text) { var o = el('option', '', text); o.value = value; return o; }

  // Tap-to-pick answers with a text box for anything else; together they give one list
  function chips(id) {
    var box = $(id), other = $(id + '-other'), offered = [];
    function boxes() { return Array.prototype.slice.call(box.querySelectorAll('input')); }
    function get() {
      var out = boxes().filter(function (b) { return b.checked; }).map(function (b) { return b.value; });
      other.value.split(',').forEach(function (t) { t = t.trim(); if (t && out.indexOf(t) < 0) out.push(t); });
      return out;
    }
    function set(list) {
      boxes().forEach(function (b) { b.checked = list.indexOf(b.value) >= 0; });
      other.value = list.filter(function (t) { return offered.indexOf(t) < 0; }).join(', ');
    }
    function suggest(list) {
      var had = get();
      offered = list; box.textContent = ''; box.hidden = !list.length;
      other.placeholder = list.length ? 'Other skills' : 'Separate your skills with commas';
      list.forEach(function (t) {
        var l = el('label'), b = el('input');
        b.type = 'checkbox'; b.value = t;
        l.appendChild(b); l.appendChild(el('span', '', t)); box.appendChild(l);
      });
      set(had);
    }
    return { get: get, set: set, suggest: suggest, first: function () { return boxes()[0] || other; } };
  }
  var skills = chips('job-skills'), langs = chips('job-langs');
  langs.suggest(['Telugu', 'Hindi', 'English']);
  $('job-langs-other').placeholder = 'Other languages';

  // Jobs and qualifications: one entry to start with, more on request
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var NOW = new Date(), PRESENT = 'Present', STUDYING = 'Still studying';
  function entries(id, max, title, setup) {
    var box = $(id).querySelector('.job-entries'), add = $(id).querySelector('.job-add'), tpl = $(id + '-entry');
    function all() { return Array.prototype.slice.call(box.children); }
    function number() {
      all().forEach(function (n, i) {
        n.querySelector('.job-entry-head b').textContent = title(i);
        n.setAttribute('aria-label', title(i));
        n.querySelector('.job-entry-head button').hidden = box.children.length === 1;
      });
      add.hidden = box.children.length >= max;
    }
    function append(values) {
      var n = tpl.content.firstElementChild.cloneNode(true);
      setup(n);
      Object.keys(values || {}).forEach(function (k) { var f = field(n, k); if (f) { f.value = values[k]; f.dispatchEvent(new Event('change')); } });
      n.querySelector('.job-entry-head button').addEventListener('click', function () { n.remove(); number(); add.focus(); });
      box.appendChild(n); number();
      return n;
    }
    add.addEventListener('click', function () { append().querySelector('input, select').focus(); });
    append();
    return { all: all, set: function (list) { box.textContent = ''; (list.length ? list : [{}]).forEach(append); } };
  }
  function field(n, k) { return n.querySelector('[data-k="' + k + '"]'); }
  function val(n, k) { return field(n, k).value.trim(); }
  function years(select, first) {
    select.appendChild(opt('', 'Year'));
    if (first) select.appendChild(opt(first, first));
    for (var y = NOW.getFullYear(); y > NOW.getFullYear() - 50; y--) select.appendChild(opt(String(y), String(y)));
  }
  function months(select) {
    select.appendChild(opt('', 'Month'));
    MONTHS.forEach(function (m, i) { select.appendChild(opt((i < 9 ? '0' : '') + (i + 1), m)); });
  }
  var work = entries('job-work', 6, function (i) { return i ? 'Earlier job' : 'Current or latest job'; }, function (n) {
    months(field(n, 'fromMonth')); years(field(n, 'fromYear'));
    months(field(n, 'toMonth')); years(field(n, 'toYear'), PRESENT);
    field(n, 'toYear').addEventListener('change', function () { field(n, 'toMonth').hidden = this.value === PRESENT; });
  });
  var edu = entries('job-edu', 4, function (i) { return i ? 'Other qualification' : 'Highest qualification'; }, function (n) { years(field(n, 'year'), STUDYING); });
  // Dates are saved as "2021-03", or "Present" for a job the applicant still has
  function when(n, k) { return val(n, k + 'Year') === PRESENT ? PRESENT : val(n, k + 'Year') + '-' + val(n, k + 'Month'); }
  function say(d) { return d === PRESENT ? d : MONTHS[d.slice(5) - 1] + ' ' + d.slice(0, 4); }
  function showWork() {
    $('job-work').hidden = !$('job-exp').value || $('job-exp').value === 'Fresher';
    questions.forEach(function (x) { x.box.hidden = !!x.q.skipFor && x.q.skipFor === $('job-exp').value; });
  }

  // Extra questions (assets/careers-questions.js), shown next to the work experience
  function rupees(t) { var n = Number(String(t).replace(/[^\d]/g, '')); return n ? n.toLocaleString('en-IN') : ''; }
  var questions = window.EVGO_QUESTIONS.map(function (q) {
    var box = el('label', 'field f-half f-pair'), title = el('span', '', q.label), input = el(q.options ? 'select' : 'input');
    if (q.optional) { title.appendChild(document.createTextNode(' ')); title.appendChild(el('em', '', '(optional)')); }
    if (q.options) { input.appendChild(opt('', 'Choose')); q.options.forEach(function (o) { input.appendChild(opt(o, o)); }); } else { input.type = 'text'; input.maxLength = 200; input.autocomplete = 'off'; }
    if (q.type === 'money') {
      input.inputMode = 'numeric'; input.maxLength = 12; input.placeholder = '₹ 25,000';
      input.addEventListener('change', function () { input.value = rupees(input.value); });
    }
    box.appendChild(title); box.appendChild(input);
    if (q.hint) box.appendChild(el('small', '', q.hint));
    input.addEventListener('input', function () { box.classList.remove('is-missing'); });
    $('job-questions').appendChild(box);
    return {
      q: q, box: box, input: input,
      get: function () { var v = input.value.trim(); return box.hidden || !v ? '' : q.type === 'money' ? '₹' + rupees(v) : v; },
      set: function (v) { input.value = q.type === 'money' ? rupees(v || '') : v || ''; box.classList.remove('is-missing'); }
    };
  });
  // Shows what is wrong with the first unanswered question; true when all are fine
  function checkQuestions() {
    return questions.every(function (x) {
      if (x.box.hidden) return true;
      var v = x.get();
      if (!v) return x.q.optional || err('Please ' + (x.q.options ? 'choose' : 'enter') + ': ' + x.q.label + '.', x.input);
      var n = Number(v.replace(/[^\d]/g, ''));
      return x.q.type !== 'money' || (n >= 1000 && n <= 1000000) || err('Please enter the amount per month in rupees, for example 25,000.', x.input);
    });
  }
  $('job-exp').addEventListener('change', showWork);

  // Reads the resume part of the form; returns null after showing what is missing
  function readResume() {
    var r = { work: [], education: [], skills: skills.get(), languages: langs.get(), certificates: $('job-certs').value.trim() };
    function miss(msg, node) { err(msg, node); return true; }
    var thisMonth = NOW.getFullYear() + '-' + ('0' + (NOW.getMonth() + 1)).slice(-2);
    var stop = !$('job-work').hidden && work.all().some(function (n) {
      if (!val(n, 'employer')) return miss('Please enter the company name.', field(n, 'employer'));
      if (!val(n, 'role')) return miss('Please enter your role in this job.', field(n, 'role'));
      var from = when(n, 'from'), to = when(n, 'to');
      if (from.length !== 7) return miss('Please choose the month and year you started.', field(n, val(n, 'fromMonth') ? 'fromYear' : 'fromMonth'));
      if (to.length !== 7) return miss('Please choose the month and year you left, or “Present”.', field(n, val(n, 'toMonth') || !val(n, 'toYear') ? 'toYear' : 'toMonth'));
      if (from > thisMonth) return miss('The start date is in the future. Please check it.', field(n, 'fromYear'));
      if (to !== PRESENT && to > thisMonth) return miss('If you still work here, please choose “Present”.', field(n, 'toYear'));
      if (to !== PRESENT && to < from) return miss('The end date is before the start date. Please check them.', field(n, 'toYear'));
      if (!val(n, 'did')) return miss('Please tell us what you did in this job.', field(n, 'did'));
      r.work.push({ employer: val(n, 'employer'), role: val(n, 'role'), from: from, to: to, did: val(n, 'did') });
      return false;
    });
    stop = stop || edu.all().some(function (n) {
      if (!val(n, 'qualification')) return miss('Please choose your qualification.', field(n, 'qualification'));
      if (!val(n, 'year')) return miss('Please choose the year you completed it.', field(n, 'year'));
      if (!val(n, 'institute')) return miss('Please enter your school or college.', field(n, 'institute'));
      r.education.push({ qualification: val(n, 'qualification'), subject: val(n, 'subject'), institute: val(n, 'institute'), year: val(n, 'year') });
      return false;
    });
    if (stop) return null;
    if (!r.skills.length) { err('Please add at least one skill.', skills.first()); return null; }
    if (!r.languages.length) { err('Please add at least one language.', langs.first()); return null; }
    return r;
  }

  // Position dropdown; choosing one fills the description box
  function list(l) {
    var d = el('div'), ul = el('ul', 'hire-list');
    d.appendChild(el('h3', '', l.title));
    if (l.text) d.appendChild(el('p', '', l.text));
    (l.items || []).forEach(function (t) { ul.appendChild(el('li', '', t)); });
    if (l.items) d.appendChild(ul);
    return d;
  }
  function current() { return OPENINGS.filter(function (o) { return o.id === position.value; })[0]; }
  function showRole() {
    var box = $('job-role'), o = current();
    box.textContent = '';
    box.hidden = !position.value;
    skills.suggest((o && o.skills) || []);
    // The agreement names the job description only when there is one, and must be ticked again for each job
    $('job-agree-role').hidden = !o;
    $('job-consent').checked = false;
    if (o) {
      box.appendChild(el('p', 'job-meta', o.team + ' · ' + o.count + (o.count === 1 ? ' opening' : ' openings')));
      if (o.headline) box.appendChild(el('p', 'job-headline', o.headline));
      box.appendChild(el('p', '', o.intro));
      var cols = el('div', 'job-cols');
      o.lists.forEach(function (l) { cols.appendChild(list(l)); });
      box.appendChild(cols);
      if (o.closing) box.appendChild(el('p', '', o.closing));
      if (o.call) box.appendChild(el('p', 'job-call', o.call));
    } else if (position.value === 'saved') {
      box.appendChild(el('p', '', 'You applied for this position earlier. You can still correct your application.'));
    } else if (position.value) {
      box.appendChild(el('p', '', 'Send us your details, and we will contact you when something suitable opens.'));
    }
  }
  position.appendChild(opt('', 'Choose a position'));
  OPENINGS.forEach(function (o) { position.appendChild(opt(o.id, o.title)); });
  position.appendChild(opt('general', 'Other / future openings'));
  if (OPENINGS.length === 1) position.value = OPENINGS[0].id;
  position.addEventListener('change', showRole);
  showRole();

  var phone = window.EVGOPhone.attach($('job-phone'));

  function err(msg, node) {
    errorBox.textContent = msg || '';
    form.querySelectorAll('.is-invalid').forEach(function (x) { x.classList.remove('is-invalid'); });
    if (node) {
      // Show the message right where the problem is, so it is in view on phones too
      var field = node.closest('.field');
      if (field) field.appendChild(errorBox);
      else if (node.closest('.job-photo')) form.querySelector('.job-top').after(errorBox);
      else form.querySelector('.job-end').before(errorBox);
      (node.closest('.file-drop, .job-photo label') || node).classList.add('is-invalid');
      node.focus({ preventScroll: true });
      errorBox.scrollIntoView({ block: 'center' });
    }
    return false;
  }

  // Attachments. The chosen files are kept here, so people can add in steps and remove one.
  function size(b) { return b < MB ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / MB).toFixed(1) + ' MB'; }
  function dropZone(node, onFiles) {
    ['dragenter', 'dragover'].forEach(function (t) { node.addEventListener(t, function (e) { e.preventDefault(); node.classList.add('is-over'); }); });
    ['dragleave', 'drop'].forEach(function (t) { node.addEventListener(t, function (e) { e.preventDefault(); node.classList.remove('is-over'); }); });
    node.addEventListener('drop', function (e) { onFiles(e.dataTransfer.files); });
  }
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
        else if (files.some(function (g) { return g.name === f.name && g.size === f.size; })) return;
        else if (files.length >= max) problem = 'You can attach up to ' + max + ' files.';
        else files.push(f);
      });
      draw();
      err(problem, problem ? input : null);
    }
    input.addEventListener('change', function () { add(input.files); input.value = ''; });
    dropZone(drop, add);
    return {
      input: input,
      get: function () { return files; },                                     // files already saved have a path
      added: function () { return files.filter(function (f) { return !f.path; }); },
      set: function (list) { files = list.slice(); draw(); }
    };
  }
  var others = picker('job-files', MAX_OTHER);

  // Photo: cropped to a square and made smaller here, so large phone photos upload quickly
  var photo = null, photoSaved = false, photoDrop = $('job-photo-drop'), photoImg = $('job-photo-img');
  function setPhoto(blob) {
    if (photoImg.src) URL.revokeObjectURL(photoImg.src);
    photo = blob;
    if (blob) photoSaved = false;
    photoImg.hidden = $('job-photo-remove').hidden = !blob;
    photoDrop.classList.toggle('has-photo', !!blob);
    if (blob) photoImg.src = URL.createObjectURL(blob); else photoImg.removeAttribute('src');
  }
  function readPhoto(f) {
    if (!f) return;
    var img = new Image(), url = URL.createObjectURL(f);
    function fail() { URL.revokeObjectURL(url); err('That photo could not be opened. Please use a JPG or PNG photo.', $('job-photo')); }
    img.onerror = fail;
    img.onload = function () {
      var side = Math.min(img.naturalWidth, img.naturalHeight), out = Math.min(side, 800);
      var c = document.createElement('canvas'), x = c.getContext('2d');
      c.width = c.height = out;
      x.fillStyle = '#fff'; x.fillRect(0, 0, out, out);
      // Portrait photos keep a little more of the top, where the face usually is
      x.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 3, side, side, 0, 0, out, out);
      URL.revokeObjectURL(url);
      c.toBlob(function (b) { if (!b) return fail(); setPhoto(b); err(); }, 'image/jpeg', 0.88);
    };
    img.src = url;
  }
  // The photo of an application opened from the email link is not downloaded again, only marked as saved
  function markPhotoSaved(yes) {
    photoSaved = yes;
    photoDrop.classList.toggle('is-saved', yes && !photo);
    $('job-photo-text').textContent = yes && !photo ? 'Photo saved' : 'Add photo';
  }
  $('job-photo').addEventListener('change', function () { readPhoto(this.files[0]); this.value = ''; });
  $('job-photo-remove').addEventListener('click', function () { setPhoto(null); markPhotoSaved(false); $('job-photo').focus(); });
  dropZone(photoDrop, function (files) { readPhoto(files[0]); });

  // Steps
  var edit = null;      // { id, token } once an application has been saved
  var ready = null;     // the checked application, waiting for "Confirm and send"
  function show(step) {
    ['fields', 'review', 'done'].forEach(function (k) { $('job-' + k).hidden = k !== step; });
    $('job-editing').hidden = step !== 'fields' || !$('job-editing').textContent;
    if (step !== 'fields') $('job-' + step).focus({ preventScroll: true });
    form.scrollIntoView({ behavior: 'instant', block: 'start' });
  }
  function note(text, bad) {
    $('job-editing').textContent = text;
    $('job-editing').classList.toggle('is-bad', !!bad);
    $('job-editing').hidden = !text;
  }
  function send(data) {
    return fetch(cfg.supabaseUrl + '/functions/v1/careers', { method: 'POST', headers: { apikey: cfg.supabaseAnonKey }, body: data })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok || !j.ok) { var x = new Error('failed'); x.say = j.error; throw x; }
        return j;
      }); });
  }
  // Everything except the photo; early applications may still hold a resume file
  function papers(files) { return files.filter(function (f) { return f.kind !== 'Photo'; }); }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if ($('job-fields').hidden) return;
    var name = $('job-name').value.trim(), email = $('job-email').value.trim().toLowerCase();
    var mobile = phone.clean($('job-phone').value), city = $('job-city').value.trim();
    var all = others.get();
    if (!position.value) return err('Please choose a position.', position);
    if (!photo && !photoSaved) return err('Please add your photo.', $('job-photo'));
    if (name.length < 2) return err('Please enter your full name.', $('job-name'));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return err('Please enter a valid email address.', $('job-email'));
    if (!mobile) return err('Please enter a valid mobile number.', $('job-phone'));
    if (city.length < 2) return err('Please enter your current city or town.', $('job-city'));
    if (!$('job-exp').value) return err('Please choose your work experience.', $('job-exp'));
    if (!checkQuestions()) return;
    var resume = readResume();
    if (!resume) return;
    if (all.reduce(function (n, f) { return n + f.size; }, 0) > MAX_TOTAL) return err('Your files add up to more than 15 MB. Please remove one or use smaller files.', others.input);
    if (!$('job-consent').checked) return err('Please read and tick the box to submit your application.', $('job-consent'));
    err();

    var o = current(), title = o ? o.title : position.value === 'saved' ? position.options[position.selectedIndex].text : GENERAL;
    var answers = questions.map(function (x) { return [x.q.label, x.get()]; }).filter(function (a) { return a[1]; });
    var details = answers.slice();
    // Keep the exact words the applicant ticked; they are saved and emailed with the application
    var agreed = $('job-agree').cloneNode(true);
    if (!o) agreed.querySelector('[hidden]').remove();
    details.push(['Applicant ticked', agreed.textContent.trim()]);
    ready = {
      position: title, name: name, email: email, phone: mobile, city: city,
      experience: $('job-exp').value, details: details, resume: resume, message: $('job-message').value.trim(),
      website: $('job-website').value // honeypot, must stay empty
    };

    // Step 2: check the details
    function rows(id, list) {
      $(id).textContent = '';
      list.forEach(function (r) {
        if (!r[1]) return;
        var d = el('div'); d.appendChild(el('dt', '', r[0])); d.appendChild(el('dd', '', r[1])); $(id).appendChild(d);
      });
    }
    var dial = '+' + phone.dial();
    rows('job-review-key', [['Mobile number', dial + ' ' + mobile.slice(dial.length)], ['Email', email]]);
    rows('job-review-list', [['Position', title], ['Full name', name], ['City or town', city],
      ['Work experience', $('job-exp').value]].concat(answers, resume.work.map(function (w) {
        return [say(w.from) + ' to ' + say(w.to), w.role + ', ' + w.employer + '\n' + w.did];
      }), resume.education.map(function (x, i) {
        return [i ? '' : 'Education', x.qualification + (x.subject ? ', ' + x.subject : '') + '\n' + x.institute + ' (' + x.year + ')'];
      }), [['Skills', resume.skills.join(', ')], ['Languages', resume.languages.join(', ')],
      ['Certificates and licences', resume.certificates], ['About you', ready.message],
      ['Files', ['Photo'].concat(all.map(function (f) { return f.name; })).join('\n')]]));
    show('review');
  });
  $('job-back').addEventListener('click', function () { show('fields'); });

  // Step 3: send, or update the application already sent
  $('job-confirm').addEventListener('click', function () {
    var btn = this, data = new FormData();
    ready.keep = others.get().filter(function (f) { return f.path; }).map(function (f) { return f.path; });
    data.append('application', JSON.stringify(ready));
    if (edit) data.append('token', edit.token);
    if (photo && !photoSaved) data.append('photo', photo, 'photo.jpg');
    others.added().forEach(function (f) { data.append('files', f, f.name); });
    btn.disabled = $('job-back').disabled = true; btn.textContent = 'Sending…';
    send(data).then(function (j) {
      var again = !!edit;
      edit = j.token ? { id: j.id, token: j.token } : null;
      if (j.files) { photoSaved = true; others.set(papers(j.files)); }
      $('job-done-title').textContent = again ? 'Your application is updated' : 'Thank you, ' + ready.name;
      $('job-done-text').textContent = 'We have received your application for ' + ready.position + '. We will contact you if your profile suits the position.';
      $('job-done-mail').textContent = 'Made a mistake? Edit it now' + (j.confirmed ? ', or later with the private link we have emailed to ' + ready.email + '. If you don’t see that email, please check your spam folder.' : '.');
      $('job-done-mail').hidden = $('job-edit').hidden = !edit;
      show('done');
    }).catch(function (x) {
      show('fields');
      form.querySelector('.job-end').before(errorBox);
      err(x.say || 'Sorry, your application could not be sent. Please try again, or write to ukch@evgo.earth.');
      errorBox.scrollIntoView({ block: 'center' });
    }).then(function () { btn.disabled = $('job-back').disabled = false; btn.textContent = 'Confirm and send'; });
  });

  function startEdit() {
    note('You are editing application #' + edit.id + '. Correct what you need, then send it again. It replaces the earlier one.');
    $('job-consent').checked = false;
    show('fields');
  }
  $('job-edit').addEventListener('click', startEdit);

  // Opened from the private link in the applicant's email
  function openLink() {
    var m = /^#edit=([a-f0-9]{64})$/.exec(location.hash);
    if (!m) return;
    history.replaceState(null, '', location.pathname); // keep the private link out of the address bar
    var data = new FormData();
    data.append('action', 'load'); data.append('token', m[1]);
    note('Opening your application…');
    $('job-fields').inert = true;
    send(data).then(function (j) {
      var a = j.application, d = {};
      (a.details || []).forEach(function (x) { d[x[0]] = x[1]; });
      var o = OPENINGS.filter(function (x) { return x.title === a.position; })[0];
      if (!o && a.position !== GENERAL) position.appendChild(opt('saved', a.position)); // the job has since closed
      position.value = o ? o.id : a.position === GENERAL ? 'general' : 'saved';
      showRole();
      $('job-name').value = a.name; $('job-email').value = a.email; $('job-city').value = a.city || '';
      $('job-phone').value = a.phone; $('job-phone').dispatchEvent(new Event('input', { bubbles: true }));
      $('job-exp').value = a.experience || '';
      $('job-message').value = a.message || '';
      showWork(); questions.forEach(function (x) { x.set(d[x.q.label]); });
      var r = a.resume || {};
      work.set((r.work || []).map(function (w) {
        var to = w.to === PRESENT ? ['', PRESENT] : [w.to.slice(5), w.to.slice(0, 4)];
        return { employer: w.employer, role: w.role, fromMonth: w.from.slice(5), fromYear: w.from.slice(0, 4), toMonth: to[0], toYear: to[1], did: w.did };
      }));
      edu.set(r.education || [{ qualification: d['Highest qualification'] || '' }]);
      skills.set(r.skills || []); langs.set(r.languages || []); $('job-certs').value = r.certificates || '';
      setPhoto(null); markPhotoSaved(j.files.some(function (f) { return f.kind === 'Photo'; }));
      others.set(papers(j.files));
      edit = { id: j.id, token: m[1] };
      startEdit();
      // Details asked for after this person applied: mark them and go to the first one
      var missing = window.EVGOMissing(a.experience, a.details, a.resume);
      if (missing.length) {
        note('Application #' + j.id + ' needs: ' + missing.join('; ') + '. Please fill these in and send it again.');
        questions.forEach(function (x) { x.box.classList.toggle('is-missing', missing.indexOf(x.q.label) >= 0); });
        var first = form.querySelector('.is-missing');
        if (first) first.scrollIntoView({ behavior: 'instant', block: 'center' });
      }
    }).catch(function (x) {
      note(x.say || 'Your application could not be opened. Please open the link from your email again.', true);
    }).then(function () { $('job-fields').inert = false; });
  }
  window.addEventListener('hashchange', openLink);
  openLink();
})();
