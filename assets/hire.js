// Hire page: budget calculator and the WhatsApp chat buttons.
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var WA_NUMBER = '917746877468';
  function wa(text) { return 'https://wa.me/' + WA_NUMBER + '?text=' + encodeURIComponent(text); }

  // "Chat with us on WhatsApp": the chosen need goes into the opening message.
  var opts = $('wa-options'), go = $('wa-go');
  if (opts && go) {
    var setMsg = function () {
      var r = opts.querySelector('input:checked');
      var need = r ? r.value : '';
      go.href = wa(need ? "Hi EVGO, I'd like to hire " + need + '.' : "Hi EVGO, I'd like to hire a vehicle.");
    };
    opts.addEventListener('change', setMsg);
    setMsg();
  }

  // Budget calculator, per month of 30 days: energy (km x battery kWh / range km x unit cost)
  // + driver salary & maintenance (fixed per day + per km) + EMI (per month).
  // Tollgate and amenities are extra. Estimate only, excluding GST.
  var UNIT_COST = 25;        // ₹ per kWh
  var OPS_PER_DAY = 3200;    // ₹ driver salary & maintenance, per day
  var OPS_PER_KM = 5;        // ₹ per km
  var DAYS = 30;            // a month is taken as 30 days
  var VEHICLES = [
    { id: 'corporate', name: 'Staff bus', size: '9 m', kwh: 184, range: 140, emiMonth: 252000 },
    { id: 'school', name: 'School bus', size: '9 m', kwh: 129, range: 100, emiMonth: 157500 },
    { id: 'special', name: 'Special purpose vehicle', size: '5 m', kwh: 32.5, range: 80, emiMonth: 84000 }
  ];
  var hb = $('hb');
  if (hb) {
    var rupee = function (n) { return '₹' + Math.round(n).toLocaleString('en-IN'); };
    var num = function (n, d) { return Number(n.toFixed(d || 0)).toLocaleString('en-IN'); };
    var vWrap = $('hb-vehicles'), kmIn = $('hb-km'), kmRange = $('hb-km-range');
    VEHICLES.forEach(function (v, i) {
      var l = document.createElement('label');
      l.className = 'hb-veh';
      l.innerHTML = '<input type="radio" name="hb-veh" value="' + v.id + '"' + (i ? '' : ' checked') + '>' +
        '<span><b>' + v.name + '</b><small>' + v.size + ', ' + v.kwh + ' kWh, up to ' + v.range + ' km a day</small></span>';
      vWrap.appendChild(l);
    });
    var cur = VEHICLES[0];
    function clampKm(v) { v = Math.round(Number(v) || 0); return Math.min(cur.range, Math.max(1, v)); }
    function render(commit) {
      var km = clampKm(kmIn.value);
      if (commit) kmIn.value = km;
      kmRange.value = km;
      var kwh = km * cur.kwh / cur.range * DAYS;
      var energy = kwh * UNIT_COST;
      var ops = (OPS_PER_DAY + OPS_PER_KM * km) * DAYS;
      var emi = cur.emiMonth;
      var total = energy + ops + emi;
      $('hb-energy').textContent = rupee(energy);
      $('hb-energy-note').textContent = num(kwh, 1) + ' units at ₹' + UNIT_COST + ' a unit';
      $('hb-ops').textContent = rupee(ops);
      $('hb-emi').textContent = rupee(emi);
      $('hb-total').textContent = rupee(total);
      // "Get a quote on WhatsApp" carries the vehicle, km a day and the estimate.
      $('hb-quote').href = wa('Hi EVGO, I would like a quote to hire a ' + cur.name.toLowerCase() + ', about ' + km +
        ' km a day. Your website estimate: ' + rupee(total) + ' a month (30 days, excluding GST; tolls and amenities extra).');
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
    render(true);
  }

})();
