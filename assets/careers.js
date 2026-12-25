// Careers page: fills the positions list (assets/careers-openings.js) and sends the application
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
    return { input: input, get: function () { return files; } };
  }
  var resume = picker('job-resume', 1), others = picker('job-files', MAX_OTHER);

  // Photo: cropped to a square and made smaller here, so large phone photos upload quickly
  var photo = null, photoDrop = $('job-photo-drop'), photoImg = $('job-photo-img');
  function setPhoto(blob) {
    if (photoImg.src) URL.revokeObjectURL(photoImg.src);
    photo = blob;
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
  $('job-photo').addEventListener('change', function () { readPhoto(this.files[0]); this.value = ''; });
  $('job-photo-remove').addEventListener('click', function () { setPhoto(null); $('job-photo').focus(); });
  dropZone(photoDrop, function (files) { readPhoto(files[0]); });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('job-name').value.trim(), email = $('job-email').value.trim().toLowerCase();
    var mobile = phone.clean($('job-phone').value), city = $('job-city').value.trim();
    var all = resume.get().concat(others.get());
    if (!position.value) return err('Please choose a position.', position);
    if (!photo) return err('Please add your photo.', $('job-photo'));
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

    var o = current(), title = o ? o.title : GENERAL;
    var details = [['Highest qualification', $('job-qual').value]];
    if ($('job-join').value) details.push(['Can join', $('job-join').value]);
    // Keep the exact words the applicant ticked; they are saved and emailed with the application
    var agreed = $('job-agree').cloneNode(true);
    if (!o) agreed.querySelector('[hidden]').remove();
    details.push(['Applicant ticked', agreed.textContent.trim()]);
    var data = new FormData();
    data.append('application', JSON.stringify({
      position: title, name: name, email: email, phone: mobile, city: city,
      experience: $('job-exp').value, details: details, message: $('job-message').value.trim(),
      website: $('job-website').value // honeypot, must stay empty
    }));
    data.append('photo', photo, 'photo.jpg');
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
        form.querySelector('.job-end').before($('job-error'));
        err(x.say || 'Sorry, your application could not be sent. Please try again, or email your resume to ukch@evgo.earth.');
      })
      .then(function () { btn.disabled = false; btn.textContent = btn.dataset.label; });
  });
})();
