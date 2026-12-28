// Letters to applicants, for the private applications page: "the role is closed" and the job offer.
// The Edge Function "careers" writes and sends them, and keeps a copy of what was sent in careers_letters.
// Nothing is sent until Send is pressed twice.
window.EVGOLetters = function (page) {
  'use strict';
  var el = page.el, add = page.add, data = page.data, busy = page.busy, date = page.date;
  var CLOSED = 'Dear {name},\n\nThank you for applying to EVGO for the position of {position}, and for your time.\n\n' +
    'We have chosen a candidate for now, so this role is closed.\n\n' +
    'We will keep your application in our database and contact you when a suitable role opens in future. If you do not want us to keep it, reply to this email and we will delete it.\n\n' +
    'We wish you all the best.\n\nRegards,\nEVGO Careers';
  // Samples until EVGO confirms them. Text in [brackets] cannot be sent, see supabase/functions/careers.
  var TERMS = ['Probation: [6 months from the joining date].', 'Notice period: [30 days in writing, from either side].',
    'Working hours: [8 hours a day, with one weekly day off].', 'Leave and holidays: [as per company policy and law].',
    'PF, ESI and other benefits: [as they apply by law].', 'Travel for work: [paid by EVGO].',
    '[This offer depends on your certificates, licences, identity and past employment being verified.]',
    '[An appointment letter with the full terms will be given on or before the joining date.]'].join('\n');
  var FIELDS = [
    ['role', 'Position', 'text'], ['type', 'Employment', 'text'],
    ['place', 'Place of work', 'text', 'all'],
    ['joining', 'Joining date', 'date'], ['accept_by', 'Accept on or before', 'date'],
    ['ctc', 'CTC per year (₹)', 'money'], ['take_home', 'Take home per month (₹)', 'money'],
    ['salary', 'How the CTC is made up (optional)', 'area', 'all', 'Paste your salary table here'],
    ['duties', 'Work, one point per line', 'area', 'all'],
    ['terms', 'Terms and conditions, one per line', 'area', 'all'],
    ['signer', 'Signed by', 'text', '', 'Name'], ['signer_title', 'Designation of the signer', 'text', '', 'For example Director']];

  // Lines up a pasted salary table: the name of each row, then its amounts in columns at least 2 spaces apart.
  // The letter reads the columns from those spaces. Other text stays as it was typed.
  var AMOUNT = '(?:(?:₹|Rs\\.?|INR) ?)?-?\\d[\\d,]*(?:\\.\\d+)?(?:/-)?';
  var isAmount = new RegExp('^(?:' + AMOUNT + '|-)$', 'i'), lastAmount = new RegExp('^(.*\\S)\\s+(' + AMOUNT + ')$', 'i');
  function tidy(text) {
    var columns = 0;
    var rows = text.replace(/\u00a0/g, ' ').split(/\r?\n/).map(function (raw) {
      var t = raw.trim(), title = !/\t| {2,}/.test(t) && /^(.*?\S)\s+((?:per |each )?month(?:ly)?)\s+((?:per )?(?:year|annum)(?:ly)?|annual(?:ly)?)$/i.exec(t);
      if (/^[-=_|+\s]{4,}$/.test(t)) return 'line';
      var c = title ? title.slice(1) :
        t.split(/ *\t */.test(t) ? / *\t */ : / {2,}/).map(function (x) { return x || '-'; });
      if (c.length > 2 || title) columns = Math.max(columns, c.length - 1);
      return c;
    });
    // Columns that came through with only one space between them
    rows = rows.map(function (c) {
      if (c === 'line' || c.length > 1) return c;
      var name = c[0], found = [], m;
      while (found.length < (columns || 2) && (m = lastAmount.exec(name))) { name = m[1]; found.unshift(m[2]); }
      return [name].concat(found);
    });
    var table = rows.filter(function (c) { return c !== 'line' && c.length > 1 && isAmount.test(c[c.length - 1]); });
    if (table.length < 2) return text;
    var wide = [];
    rows.forEach(function (c) { if (c !== 'line' && c.length > 1) c.forEach(function (x, i) { wide[i] = Math.max(wide[i] || 0, x.length); }); });
    var full = wide.reduce(function (n, w) { return n + w + 4; }, -4);
    return rows.map(function (c) {
      if (c === 'line') return '-'.repeat(full);
      if (c.length < 2) return c[0] === '-' ? '' : c[0];
      return c.map(function (x, i) { return i ? '    ' + x.padStart(wide[i]) : x.padEnd(wide[0]); }).join('');
    }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function sent(a, kind) { return a.letters.filter(function (l) { return l.kind === kind; }); }
  function number(v) { return Number(String(v).replace(/\D/g, '')) || 0; }
  function indian(v) { var n = number(v); return n ? n.toLocaleString('en-IN') : ''; }
  function post(action, a, fields) {
    page.seen();
    return page.call(action, a, fields).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.ok) { var x = new Error('letter'); x.say = j.error; throw x; }
      a.letters.unshift(j.letter);
    });
  }
  function button(text, cls, run) { var b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', run); return b; }
  // A button that sends only on the second tap
  // ready: optional, returns false when something must be filled in first
  function twice(text, sureText, run, ready) {
    var sure = false, b = button(text, 'btn', function () {
      if (ready && !ready()) return b.reset();
      if (!sure) { sure = true; b.textContent = sureText(); return; }
      sure = false; b.textContent = text; run(b);
    });
    b.reset = function () { sure = false; b.textContent = text; };
    b.addEventListener('blur', function () { if (!b.disabled) b.reset(); });
    return b;
  }
  function messageBox() {
    var t = el('textarea'), last;
    // Starts from the words that were sent last
    page.apps().forEach(function (a) { sent(a, 'closed').forEach(function (l) { if (!last || l.id > last.id) last = l; }); });
    t.value = page.drafts.closed || (last ? last.data.message : CLOSED); t.rows = 13; t.maxLength = 3000;
    t.setAttribute('aria-label', 'Message');
    t.addEventListener('input', function () { page.drafts.closed = t.value; });
    return t;
  }
  var FILLED = '{name} and {position} are filled in for each applicant.';

  // ---------- The role is closed: many applicants ----------
  function closing() {
    var box = el('div'), pos = el('select'), ul = el('ul', 'people'), text = messageBox(), say = el('p', 'err'), ticked = {}, count = el('small'), sending = false;
    pos.setAttribute('aria-label', 'Position');
    var names = [];
    page.apps().forEach(function (a) { if (names.indexOf(a.position) < 0) names.push(a.position); });
    names.sort().forEach(function (n) { add(pos, el('option', '', n)); });
    function open() { return page.apps().filter(function (a) { return a.position === pos.value && !a.letters.length; }); }
    function chosen() { return open().filter(function (a) { return ticked[a.id]; }); }
    function people(n) { return n + (n === 1 ? ' applicant' : ' applicants'); }
    function tally() {
      var n = chosen().length;
      count.textContent = n ? people(n) + ' ticked' : 'Nobody is ticked'; send.disabled = sending || !n; send.reset();
    }
    function list() {
      ul.textContent = '';
      open().forEach(function (a) {
        var c = el('input');
        c.type = 'checkbox'; c.checked = !!ticked[a.id]; c.disabled = sending;
        c.addEventListener('change', function () { ticked[a.id] = c.checked; tally(); });
        add(ul, add(el('li'), add(el('label'), c, add(el('span'), el('b', '', a.full_name),
          el('small', '', [a.city, a.experience, a.stars ? page.starText(a.stars) : 'Not rated', a.offer ? 'Offer being prepared' : ''].filter(Boolean).join(' · '))))));
      });
      ul.hidden = !ul.firstChild;
      var out = page.apps().filter(function (a) { return a.position === pos.value && a.letters.length; }).length;
      left.textContent = (ul.hidden ? 'There is nobody left to tell for this position. ' : '') + (out ? people(out) + ' not listed: already told, or sent an offer.' : '');
      all.hidden = none.hidden = ul.hidden;
      tally();
    }
    function tick(on) { return function () { open().forEach(function (a) { ticked[a.id] = on; }); list(); }; }
    var left = el('p'), all = button('Tick all', 'link', tick(true)), none = button('Clear', 'link', tick(false));
    var send = twice('Send email', function () { return 'Yes, send to ' + people(chosen().length); }, function () {
      var to = chosen(), message = text.value.trim(), done = 0, bad = [], why = '';
      if (message.length < 20) { say.textContent = 'Please write the message.'; return; }
      sending = true; pos.disabled = text.disabled = true; list();
      to.reduce(function (p, a) {
        return p.then(function () {
          say.className = ''; say.textContent = 'Sending ' + (done + bad.length + 1) + ' of ' + to.length + '… Please keep this page open.';
          return post('closed', a, [['message', message]]).then(function () { done++; delete ticked[a.id]; }, function (x) { bad.push(a.full_name); why = x.say || 'Network problem.'; });
        });
      }, Promise.resolve()).then(function () {
        sending = false; pos.disabled = text.disabled = false;
        if (!bad.length) delete page.drafts.closed;
        page.changed(); list();
        say.className = bad.length ? 'err' : 'ok';
        say.textContent = 'Sent to ' + people(done) + '.' + (bad.length ? ' Not sent to ' + bad.join(', ') + '. ' + why : '');
      });
    });
    pos.addEventListener('change', function () { ticked = {}; list(); });
    add(box, el('h2', '', 'Tell applicants that a role is closed'), el('p', 'note', 'Tick only the people you have not selected. Each gets their own email and nobody sees the others.'),
      add(el('div', 'form'), add(el('label', 'all', 'Position'), pos)), add(el('div', 'row'), count, all, none), ul, left,
      add(el('div', 'form'), add(el('label', 'all', 'Message'), text, el('small', '', FILLED))), add(el('div', 'row'), send), say);
    list();
    return box;
  }

  // ---------- One applicant: job offer, and role closed ----------
  function panel(a) {
    var box = el('div'), shown = '';
    var offer = button('Job offer', 'btn ghost', function () { toggle('offer'); });
    var closed = button('Not selected', 'btn ghost', function () { toggle('closed'); });
    function toggle(which) {
      shown = shown === which ? '' : which; paint();
      if (shown) box.lastChild.scrollIntoView({ block: 'nearest' });
    }
    function paint() {
      box.textContent = '';
      offer.setAttribute('aria-expanded', String(shown === 'offer')); closed.setAttribute('aria-expanded', String(shown === 'closed'));
      a.letters.forEach(function (l) {
        var note = el('p', 'err'), row = el('div', 'letter');
        add(row, el('h3', '', l.kind === 'offer' ? 'Job offer sent' : 'Told that the role is closed'), el('p', '', date(l.sent_at, true) + ' · ' + l.email));
        if (l.kind === 'offer') {
          var b = button('Open the letter', 'link', function () { letter(b, note, [['letter', l.id]]); });
          var d = button('Download', 'link', function () { letter(d, note, [['letter', l.id]], true); });
          add(row, el('p', '', '₹' + indian(l.data.ctc) + ' CTC per year · ₹' + indian(l.data.take_home) + ' take home per month'), add(el('div', 'row'), d, b), note);
        }
        add(box, row);
      });
      closed.hidden = sent(a, 'closed').length > 0;
      if (shown) add(box, shown === 'offer' ? offerForm() : closedForm());
    }
    // Saves a letter as a file, or opens it in a new tab. The tab is opened now, or the browser would block it.
    function letter(btn, note, fields, save) {
      var w = save ? null : window.open('', '_blank'), done = busy(btn, 'Preparing…');
      note.textContent = '';
      return page.call('offerpdf', a, fields).then(function (r) {
        if (!r.ok) return r.json().then(function (j) { var x = new Error('pdf'); x.say = j.error; throw x; });
        return r.blob();
      }).then(function (b) {
        var url = URL.createObjectURL(b);
        if (save) page.save(url, 'Job-Offer', a); else if (w) w.location = url; else location.href = url;
        setTimeout(function () { URL.revokeObjectURL(url); }, 10 * 60e3);
      }).catch(function (x) { if (w) w.close(); note.textContent = x.say || 'The letter could not be opened. Please try again.'; }).then(done);
    }

    function closedForm() {
      var f = el('div', 'letter'), text = messageBox(), say = el('p', 'err');
      var send = twice('Send email', function () { return 'Yes, send to ' + a.full_name; }, function (b) {
        var done = busy(b, 'Sending…');
        say.textContent = ''; text.disabled = true;
        post('closed', a, [['message', text.value.trim()]]).then(function () { delete page.drafts.closed; shown = ''; paint(); page.changed(); })
          .catch(function (x) { done(); text.disabled = false; say.textContent = x.say || 'The email could not be sent. Please try again.'; });
      });
      return add(f, el('h3', '', 'Tell ' + a.full_name + ' that the role is closed'),
        sent(a, 'offer').length ? el('p', 'err', 'Careful: a job offer was already sent to this applicant.') : null,
        el('p', '', 'Goes to ' + a.email + '.'), add(el('div', 'form'), add(el('label', 'all', 'Message'), text, el('small', '', FILLED))), add(el('div', 'row'), send), say);
    }

    function start() {
      var saved = page.drafts['offer' + a.id] || (a.offer && a.offer.data), last = null, job = (window.EVGO_OPENINGS || []).filter(function (o) { return o.title === a.position; })[0];
      if (saved) return saved;
      // Terms and signer carry over from the offer that was saved last, so they are confirmed only once
      page.apps().forEach(function (x) { if (x.offer && (!last || x.offer.saved_at > last.saved_at)) last = x.offer; });
      last = last ? last.data : {};
      var week = new Date(Date.now() + 7 * 864e5 + 5.5 * 36e5).toISOString().slice(0, 10);
      return { role: job ? a.position : '', type: last.type || '[Full time]', place: job && job.offer ? job.offer.place : '', joining: '', accept_by: week, ctc: '', take_home: '', salary: '',
        duties: job && job.offer ? job.offer.duties : '', terms: last.terms || TERMS, signer: last.signer || '', signer_title: last.signer_title || '' };
    }
    function offerForm() {
      var f = el('div', 'letter'), grid = el('div', 'form'), say = el('p', 'err'), warn = el('div', 'warn'), v = start(), inputs = {};
      FIELDS.forEach(function (x) {
        var i = el(x[2] === 'area' ? 'textarea' : 'input');
        if (x[2] === 'area') i.rows = x[0] === 'terms' ? 11 : x[0] === 'duties' ? 5 : 3; else i.type = x[2] === 'date' ? 'date' : 'text';
        if (x[2] === 'money') { i.inputMode = 'numeric'; i.addEventListener('change', function () { i.value = indian(i.value); }); }
        i.value = x[2] === 'money' ? indian(v[x[0]] || '') : v[x[0]] || '';
        if (x[4]) i.placeholder = x[4];
        if (x[0] === 'salary') {
          var fit = function () { i.value = tidy(i.value); i.rows = Math.max(4, Math.min(30, i.value.split('\n').length + 1)); };
          i.className = 'table'; i.wrap = 'off'; i.maxLength = 6000; i.spellcheck = false; fit();
          i.addEventListener('change', fit);
          i.addEventListener('paste', function () { setTimeout(function () { fit(); page.drafts['offer' + a.id] = read(); }); });
        }
        i.addEventListener('input', function () { page.drafts['offer' + a.id] = read(); say.textContent = ''; check(); });
        inputs[x[0]] = i;
        add(grid, add(el('label', x[3] || '', x[1]), i));
      });
      function read() {
        var o = {};
        FIELDS.forEach(function (x) { o[x[0]] = x[2] === 'money' ? number(inputs[x[0]].value) : inputs[x[0]].value.trim(); });
        return o;
      }
      var warnText = el('p');
      add(warn, warnText, button('Use them as written', 'btn ghost', function () {
        FIELDS.forEach(function (x) { if (x[2] !== 'money' && x[2] !== 'date') inputs[x[0]].value = inputs[x[0]].value.replace(/[[\]]/g, ''); });
        page.drafts['offer' + a.id] = read(); say.textContent = ''; check();
      }));
      function check() {
        var n = (JSON.stringify(read()).match(/\[/g) || []).length;
        warn.hidden = !n;
        FIELDS.forEach(function (x) { if (inputs[x[0]].value.trim()) inputs[x[0]].classList.remove('need'); });
        warnText.textContent = (n === 1 ? '1 term is' : n + ' terms are') + ' in [brackets]. These are samples, not confirmed EVGO terms. Change them, or use them as written. The offer cannot be sent or downloaded before that.';
      }
      // Before sending or downloading: marks what is still empty and says what to do
      function ready() {
        var empty = FIELDS.filter(function (x) { return !/optional/.test(x[1]) && x[0] !== 'type' && x[0] !== 'duties' && !(x[2] === 'money' ? number(inputs[x[0]].value) : inputs[x[0]].value.trim()); });
        FIELDS.forEach(function (x) { inputs[x[0]].classList.toggle('need', empty.indexOf(x) >= 0); });
        check(); say.className = 'err';
        say.textContent = (empty.length ? 'Please fill in: ' + empty.map(function (x) { return x[1].replace(/ \(₹\)|, one per line/, ''); }).join(', ') + '. ' : '') +
          (warn.hidden ? '' : 'Some terms are still in [brackets]: change them, or press “Use them as written”.');
        if (empty.length) inputs[empty[0][0]].focus();
        return !say.textContent;
      }
      function save() {
        var o = read();
        return data(page.sb.from('careers_offers').upsert({ application_id: a.id, data: o })).then(function () {
          a.offer = { application_id: a.id, data: o, saved_at: new Date().toISOString() }; delete page.drafts['offer' + a.id]; page.changed();
          return o;
        }, function () { var x = new Error('save'); x.say = 'The offer could not be saved. Please try again.'; throw x; });
      }
      function lock(on) { FIELDS.forEach(function (x) { inputs[x[0]].disabled = on; }); }
      var keep = button('Save draft', 'btn ghost', function () {
        var done = busy(keep, 'Saving…');
        save().then(function () { say.className = 'ok'; say.textContent = 'Draft saved.'; }, function (x) { say.className = 'err'; say.textContent = x.say; }).then(done);
      });
      var look = button('See the letter', 'btn ghost', function () { say.className = 'err'; letter(look, say, [['offer', JSON.stringify(read())]]); });
      // The finished letter without emailing it, to print, sign or share yourself
      var get = button('Download letter', 'btn ghost', function () {
        if (!ready()) return;
        var done = busy(get, 'Preparing…');
        say.className = 'err'; say.textContent = '';
        save().then(function (o) { done(); return letter(get, say, [['offer', JSON.stringify(o)], ['final', '1']], true); }, function (x) { done(); say.textContent = x.say; });
      });
      var send = twice('Send offer', function () { return 'Yes, send to ' + a.full_name; }, function (b) {
        var done = busy(b, 'Sending…');
        say.className = 'err'; say.textContent = ''; lock(true);
        save().then(function (o) { return post('offer', a, [['offer', JSON.stringify(o)]]); }).then(function () { shown = ''; paint(); page.changed(); })
          .catch(function (x) { done(); lock(false); check(); say.textContent = x.say || 'The offer could not be sent. Please try again.'; });
      }, ready);
      check();
      return add(f, el('h3', '', sent(a, 'offer').length ? 'Revised job offer' : 'Job offer'),
        el('p', '', 'The letter goes to ' + a.email + ' as a PDF, with a copy to EVGO.' + (asks() ? ' ' + asks() : '')), grid, warn, add(el('div', 'row'), send, get, look, keep), say);
    }
    function asks() {
      var d = a.details.filter(function (x) { return /take home/.test(x[0]); }).map(function (x) { return x[0].replace(' (per month)', '') + ': ' + x[1]; });
      return d.length ? d.join(', ') + ' per month.' : '';
    }
    paint();
    if (page.drafts['offer' + a.id]) { shown = 'offer'; paint(); }
    return { offer: offer, closed: closed, box: box };
  }

  return {
    panel: panel, closing: closing,
    status: function (a) { var l = a.letters[0]; return l ? (l.kind === 'offer' ? 'Offer sent ' : 'Told role is closed ') + date(l.sent_at) : a.offer ? 'Offer being prepared' : ''; }
  };
};
