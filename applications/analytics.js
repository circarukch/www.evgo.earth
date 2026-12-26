// Analytics on the private applications page: counts the applications already loaded there, nothing else.
// EVGOAnalytics(box, apps, missing, show): show(text, ids) opens the list with only those applications.
window.EVGOAnalytics = (function () {
  'use strict';
  var DAY = 864e5, IST = 5.5 * 36e5;
  var EXPERIENCE = ['Fresher', 'Less than 2 years', '2 to 5 years', '5 to 10 years', 'More than 10 years'];
  var CURRENT = 'Current take home (per month)', EXPECTED = 'Expected take home (per month)', RATINGS = [[5, '5 stars'], [4, '4 stars'], [3, '3 stars'], [2, '2 stars'], [1, '1 star'], [0, 'Not rated']], NONE = 'Not given', OTHERS = 'All others';
  var position = '', period = '0', stars = []; // stars: the ratings ticked in the filter, none means all

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function add(parent) { for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]); return parent; }
  function many(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }
  function ids(list) { return list.map(function (a) { return a.id; }); }
  function detail(a, label) { var d = a.details.filter(function (x) { return x[0] === label; })[0]; return d ? d[1] : ''; }
  function money(a, label) { return Number(detail(a, label).replace(/\D/g, '')) || 0; }
  function rupees(n) { return '₹' + Math.round(n).toLocaleString('en-IN'); }
  function middle(l) {
    l = l.slice().sort(function (a, b) { return a - b; });
    var h = l.length >> 1;
    return l.length % 2 ? l[h] : (l[h - 1] + l[h]) / 2;
  }

  // Counts by what of(a) returns, one value or several. Spelling with other capitals or spaces is the same value.
  function group(list, of) {
    var by = {}, out = [];
    list.forEach(function (a) {
      var seen = {};
      [].concat(of(a)).forEach(function (v) {
        v = String(v || '').trim().replace(/\s+/g, ' ') || NONE;
        var k = 'k' + v.toLowerCase();
        if (seen[k]) return;
        seen[k] = 1;
        if (!by[k]) out.push(by[k] = { name: v, apps: [] });
        by[k].apps.push(a);
      });
    });
    return out;
  }
  function sorted(rows, order) {
    return rows.sort(function (a, b) {
      if ((a.name === NONE) !== (b.name === NONE)) return a.name === NONE ? 1 : -1;
      return order ? order.indexOf(a.name) - order.indexOf(b.name) : b.apps.length - a.apps.length || a.name.localeCompare(b.name);
    });
  }
  function top(rows, max) {
    if (rows.length <= max) return rows;
    var rest = [];
    rows.slice(max - 1).forEach(function (r) { r.apps.forEach(function (a) { if (rest.indexOf(a) < 0) rest.push(a); }); });
    return rows.slice(0, max - 1).concat({ name: OTHERS, apps: rest });
  }

  // ---------- Received over time: days, then weeks, then months, as the time span grows ----------
  function dayOf(t) { return Math.floor((Date.parse(t) + IST) / DAY); } // day number in India
  function label(day, year) { return new Date(day * DAY).toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short', year: year ? 'numeric' : undefined }); }
  function times(list, days) {
    var today = dayOf(new Date().toISOString()), first = Math.min.apply(null, list.map(function (a) { return dayOf(a.created_at); }));
    var from = days ? today - days + 1 : Math.min(first, today - 6), span = today - from + 1, out = [], d;
    if (span <= 31) for (d = from; d <= today; d++) out.push({ from: d, to: d, name: label(d), full: label(d, true) });
    else if (span <= 182) for (d = from - (from + 3) % 7; d <= today; d += 7) out.push({ from: d, to: d + 6, name: label(d), full: 'Week from ' + label(d, true) });
    else {
      var m = new Date(from * DAY), y = m.getUTCFullYear(), n = m.getUTCMonth();
      while ((d = Date.UTC(y, n, 1) / DAY) <= today) {
        var t = new Date(d * DAY);
        out.push({ from: d, to: Date.UTC(y, ++n, 1) / DAY - 1, name: t.toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'short', year: '2-digit' }), full: t.toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'long', year: 'numeric' }) });
      }
    }
    out.unit = span <= 31 ? 'day' : span <= 182 ? 'week' : 'month';
    out.forEach(function (c) { c.apps = list.filter(function (a) { var x = dayOf(a.created_at); return x >= c.from && x <= c.to; }); });
    return out;
  }

  return function draw(box, apps, missing, show) {
    box.textContent = '';
    if (!apps.length) return add(box, el('p', 'empty', 'Analytics will appear here as people apply.'));

    // ---------- Filters ----------
    function choose(name, value, options, set) {
      var s = el('select');
      s.setAttribute('aria-label', name);
      options.forEach(function (o) { var x = el('option', '', o[1]); x.value = o[0]; add(s, x); });
      s.value = value;
      s.addEventListener('change', function () { set(s.value); draw(box, apps, missing, show); box.querySelector('[aria-label="' + name + '"]').focus(); });
      return s;
    }
    var positions = sorted(group(apps, function (a) { return a.position; }));
    if (!positions.some(function (p) { return p.name === position; })) position = '';
    add(box, add(el('div', 'pick'),
      choose('Position', position, [['', 'All positions']].concat(positions.map(function (p) { return [p.name, p.name]; })), function (v) { position = v; }),
      choose('Period', period, [['0', 'All time'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days']], function (v) { period = v; })));
    var rate = el('div', 'rate');
    rate.setAttribute('role', 'group'); rate.setAttribute('aria-label', 'Rating');
    RATINGS.forEach(function (r) {
      var b = el('button', '', r[1]), at = stars.indexOf(r[0]);
      b.type = 'button'; b.setAttribute('aria-pressed', String(at >= 0));
      b.addEventListener('click', function () {
        if (at >= 0) stars.splice(at, 1); else stars.push(r[0]);
        draw(box, apps, missing, show);
        box.querySelectorAll('.rate button')[RATINGS.indexOf(r)].focus();
      });
      add(rate, b);
    });
    add(box, rate);

    var today = dayOf(new Date().toISOString()), days = Number(period);
    var ofPosition = apps.filter(function (a) { return (!position || a.position === position) && (!stars.length || stars.indexOf(a.stars) >= 0); });
    var list = ofPosition.filter(function (a) { return !days || dayOf(a.created_at) > today - days; });
    if (!list.length) return add(box, el('p', 'empty', 'No applications match. Change the position, period or stars.'));

    // ---------- Headline numbers ----------
    var week = list.filter(function (a) { return dayOf(a.created_at) > today - 7; });
    var soon = list.filter(function (a) { return /^(Immediately|Within 15 days)$/.test(detail(a, 'Can join')); });
    var lack = list.filter(function (a) { return missing(a).length; });
    var tiles = el('div', 'tiles');
    [['Applications', list], days === 7 ? null : ['In the last 7 days', week], ['Can join within 15 days', soon], ['Missing details', lack]].filter(Boolean).forEach(function (t) {
      var b = el('button', 'tile');
      b.type = 'button'; b.disabled = !t[1].length;
      add(b, el('span', '', t[0]), el('b', '', t[1].length));
      b.addEventListener('click', function () { show(t[0] !== 'Applications' ? t[0] : list.length < apps.length ? 'Filtered in Analytics' : '', ids(t[1])); });
      add(tiles, b);
    });
    add(box, tiles, el('p', 'hint', 'Tap any number or bar to see those applicants.'));

    var grid = el('div', 'cards');
    add(box, grid);
    function card(title, note, wide) { return add(grid, add(el('section', 'card' + (wide ? ' wide' : '')), el('h2', '', title), note && el('p', 'note', note))).lastChild; }

    // ---------- Over time ----------
    var cols = times(list, days), high = Math.max.apply(null, cols.map(function (c) { return c.apps.length; }));
    var time = card('Applications received', '', true), say = el('p', 'note'), plot = el('div', 'plot'), axis = el('div', 'axis' + (cols.length > 14 ? ' tight' : ''));
    var usual = 'By ' + cols.unit + ', India time', every = Math.ceil(cols.length / 6);
    say.textContent = usual;
    cols.forEach(function (c, i) {
      var b = el('button'), bar = el('i'), n = c.apps.length, words = c.full + ': ' + many(n, 'application');
      b.type = 'button'; b.setAttribute('aria-label', words);
      bar.style.height = n / high * 100 + '%';
      if (n && (cols.length <= 14 || n === high)) bar.setAttribute('data-n', n);
      ['mouseenter', 'focus'].forEach(function (e) { b.addEventListener(e, function () { say.textContent = words; }); });
      ['mouseleave', 'blur'].forEach(function (e) { b.addEventListener(e, function () { say.textContent = usual; }); });
      if (n) b.addEventListener('click', function () { show(c.full, ids(c.apps)); }); else b.setAttribute('aria-disabled', 'true');
      add(plot, add(b, bar));
      add(axis, el('span', '', (cols.length - 1 - i) % every ? '' : c.name));
    });
    add(time, say, plot, axis);

    // ---------- Bars ----------
    function bars(title, rows, note) {
      var c = card(title, note), ul = el('ul', 'bars'), max = Math.max.apply(null, rows.map(function (r) { return r.apps.length; }));
      rows.forEach(function (r) {
        var b = el('button', r.name === NONE || r.name === OTHERS || r.name === 'Not rated' ? 'none' : ''), track = el('span', 'track'), bar = el('i');
        b.type = 'button'; bar.style.width = r.apps.length / max * 100 + '%';
        b.addEventListener('click', function () { show(title + ': ' + r.name, ids(r.apps)); });
        add(ul, add(el('li'), add(b, el('span', 'name', r.name), add(track, bar), el('b', '', r.apps.length))));
      });
      add(c, ul);
    }
    var join = window.EVGO_QUESTIONS.filter(function (q) { return q.label === 'Can join'; })[0];

    // ---------- Take home ----------
    var both = list.filter(function (a) { return money(a, CURRENT) && money(a, EXPECTED); }), want = list.filter(function (a) { return money(a, EXPECTED); });
    var pay = card('Take home per month', want.length ? 'The middle amount: half ask for less, half ask for more.' : 'No answers yet. Earlier applicants can be asked from the applications list.', true);
    if (want.length) {
      var table = el('table'), head = el('tr'), body = el('tbody');
      ['Experience', 'Now', 'Expected', 'Rise', 'People'].forEach(function (t) { var th = el('th', '', t); th.scope = 'col'; add(head, th); });
      sorted(group(want, function (a) { return a.experience; }), EXPERIENCE).concat(both.length ? { name: 'All who gave both', apps: both, total: true } : []).forEach(function (r) {
        // Freshers have no current take home, so they are never in a comparison
        var pair = r.apps.filter(function (a) { return both.indexOf(a) >= 0; }), used = pair.length ? pair : r.apps, tr = el('tr', r.total ? 'total' : ''), th = el('th', '', r.name);
        var now = pair.length && middle(pair.map(function (a) { return money(a, CURRENT); })), ask = middle(used.map(function (a) { return money(a, EXPECTED); }));
        var rise = now && Math.round((ask / now - 1) * 100);
        th.scope = 'row';
        add(tr, th, el('td', '', now ? rupees(now) : '–'), el('td', '', rupees(ask)), el('td', '', now ? (rise > 0 ? '+' : '') + rise + '%' : '–'), el('td', '', used.length));
        add(body, tr);
      });
      add(pay, add(el('div', 'scroll'), add(table, add(el('thead'), head), body)));

      // Expected amounts in steps of 5,000, or 10,000 and more when they are far apart
      var sums = want.map(function (a) { return money(a, EXPECTED); }), low = Math.min.apply(null, sums), most = Math.max.apply(null, sums), step = 5000;
      while (Math.floor(most / step) - Math.floor(low / step) > 7) step *= 2;
      var bands = [];
      for (var s = Math.floor(low / step) * step; s <= most; s += step) bands.push(s);
      bars('Expected take home', bands.map(function (s) {
        return { name: '₹' + s / 1000 + 'k to ₹' + (s + step) / 1000 + 'k', apps: want.filter(function (a) { var m = money(a, EXPECTED); return m >= s && m < s + step; }) };
      }).filter(function (r) { return r.apps.length; }), 'Per month. ₹20k is ₹20,000.');
    }

    grid = add(box, el('div', 'more')).lastChild;
    bars('Rating', RATINGS.map(function (r) { return { name: r[1], apps: list.filter(function (a) { return a.stars === r[0]; }) }; }).filter(function (r) { return r.apps.length; }));
    bars('Work experience', sorted(group(list, function (a) { return a.experience; }), EXPERIENCE));
    bars('Can join', sorted(group(list, function (a) { return detail(a, 'Can join'); }), join.options));
    bars('City or town', top(sorted(group(list, function (a) { return a.city && a.city.trim().replace(/^./, function (c) { return c.toUpperCase(); }); })), 8));
    bars('Highest qualification', top(sorted(group(list, function (a) { var e = a.resume && a.resume.education; return e && e[0] && e[0].qualification; })), 8));
    bars('Skills', top(sorted(group(list, function (a) { return (a.resume && a.resume.skills) || []; })), 12), 'One applicant can have several.');
    if (!position && positions.length > 1) bars('Position', top(sorted(group(list, function (a) { return a.position; })), 8));
  };
})();
