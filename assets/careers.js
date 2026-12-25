// Careers page: fills the positions list (assets/careers-openings.js) and sends the application
// form with its attachments to the Supabase Edge Function "careers", which stores the files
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
  var position = $('job-position');

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function opt(value, text) { var o = el('option', '', text); o.value = value; return o; }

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
    $('job-error').textContent = msg || '';
    form.querySelectorAll('.is-invalid').forEach(function (x) { x.classList.remove('is-invalid'); });
    if (node) {
      // Show the message right where the problem is, so it is in view on phones too
      var field = node.closest('.field');
      if (field) field.appendChild($('job-error'));
      else if (node.closest('.job-photo')) form.querySelector('.job-top').after($('job-error'));
      else form.querySelector('.job-end').before($('job-error'));
      (node.closest('.file-drop, .job-photo label') || node).classList.add('is-invalid');
      node.focus();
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
        else if (max === 1) files = [f];
        else if (files.some(function (g) { return g.name === f.name && g.size === f.size; })) return;
        else if (files.length >= max) problem = 'You can attach up to ' + max + ' other files.';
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
  var resume = picker('job-resume', 1), others = picker('job-files', MAX_OTHER);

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
  function saved(kind, files) { return files.filter(function (f) { return f.kind === kind; }); }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if ($('job-fields').hidden) return;
    var name = $('job-name').value.trim(), email = $('job-email').value.trim().toLowerCase();
    var mobile = phone.clean($('job-phone').value), city = $('job-city').value.trim();
    var all = resume.get().concat(others.get());
    if (!position.value) return err('Please choose a position.', position);
    if (!photo && !photoSaved) return err('Please add your photo.', $('job-photo'));
    if (name.length < 2) return err('Please enter your full name.', $('job-name'));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return err('Please enter a valid email address.', $('job-email'));
    if (!mobile) return err('Please enter a valid mobile number.', $('job-phone'));
    if (city.length < 2) return err('Please enter your current city or town.', $('job-city'));
    if (!$('job-qual').value) return err('Please choose your highest qualification.', $('job-qual'));
    if (!$('job-exp').value) return err('Please choose your work experience.', $('job-exp'));
    if (!resume.get().length) return err('Please attach your resume.', resume.input);
    if (all.reduce(function (n, f) { return n + f.size; }, 0) > MAX_TOTAL) return err('Your files add up to more than 15 MB. Please remove one or use smaller files.', others.input);
    if (!$('job-consent').checked) return err('Please read and tick the box to submit your application.', $('job-consent'));
    err();

    var o = current(), title = o ? o.title : position.value === 'saved' ? position.options[position.selectedIndex].text : GENERAL;
    var details = [['Highest qualification', $('job-qual').value]];
    if ($('job-join').value) details.push(['Can join', $('job-join').value]);
    // Keep the exact words the applicant ticked; they are saved and emailed with the application
    var agreed = $('job-agree').cloneNode(true);
    if (!o) agreed.querySelector('[hidden]').remove();
    details.push(['Applicant ticked', agreed.textContent.trim()]);
    ready = {
      position: title, name: name, email: email, phone: mobile, city: city,
      experience: $('job-exp').value, details: details, message: $('job-message').value.trim(),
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
    rows('job-review-list', [['Position', title], ['Full name', name], ['City or town', city], ['Qualification', $('job-qual').value],
      ['Work experience', $('job-exp').value], ['Can join', $('job-join').value], ['Your note', ready.message],
      ['Files', ['Photo'].concat(all.map(function (f) { return f.name; })).join('\n')]]);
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
    resume.added().forEach(function (f) { data.append('resume', f, f.name); });
    others.added().forEach(function (f) { data.append('files', f, f.name); });
    btn.disabled = $('job-back').disabled = true; btn.textContent = 'Sending…';
    send(data).then(function (j) {
      var again = !!edit;
      edit = j.token ? { id: j.id, token: j.token } : null;
      if (j.files) { photoSaved = true; resume.set(saved('Resume', j.files)); others.set(saved('Other', j.files)); }
      $('job-done-title').textContent = again ? 'Your application is updated' : 'Thank you, ' + ready.name;
      $('job-done-text').textContent = 'We have received your application for ' + ready.position + '. We will contact you if your profile suits the position.';
      $('job-done-mail').textContent = 'Made a mistake? Edit it now' + (j.confirmed ? ', or later with the private link we have emailed to ' + ready.email + '. If you don’t see that email, please check your spam folder.' : '.');
      $('job-done-mail').hidden = $('job-edit').hidden = !edit;
      show('done');
    }).catch(function (x) {
      show('fields');
      form.querySelector('.job-end').before($('job-error'));
      err(x.say || 'Sorry, your application could not be sent. Please try again, or email your resume to ukch@evgo.earth.');
      $('job-error').scrollIntoView({ block: 'center' });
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
      $('job-exp').value = a.experience || ''; $('job-qual').value = d['Highest qualification'] || ''; $('job-join').value = d['Can join'] || '';
      $('job-message').value = a.message || '';
      setPhoto(null); markPhotoSaved(saved('Photo', j.files).length > 0);
      resume.set(saved('Resume', j.files)); others.set(saved('Other', j.files));
      edit = { id: j.id, token: m[1] };
      startEdit();
    }).catch(function (x) {
      note(x.say || 'Your application could not be opened. Please open the link from your email again.', true);
    }).then(function () { $('job-fields').inert = false; });
  }
  window.addEventListener('hashchange', openLink);
  openLink();
})();
