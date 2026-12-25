// Extra questions in the careers form. To ask something new, add a line here; no Supabase change is needed.
// The answer goes into the email, the PDF and the applications page. People who applied before a question
// was added show as "missing details" on the applications page, where EVGO can ask them for it.
//   label     the question, also the name the answer is saved under: do not reword it later
//   type      'money' for a monthly amount in rupees; leave out for text; or give options for a dropdown
//   optional  true if it can be left empty (then nobody is asked for it later)
//   skipFor   the "Work experience" answer that hides the question
//   hint      small text under the box
window.EVGO_QUESTIONS = [
  { label: 'Can join', options: ['Immediately', 'Within 15 days', 'Within 30 days', 'Within 60 days', 'Later'], optional: true },
  { label: 'Current take home (per month)', type: 'money', skipFor: 'Fresher', hint: 'Not working now? Enter your last take home.' },
  { label: 'Expected take home (per month)', type: 'money' }
];
// What an application still lacks, as a list of labels
window.EVGOMissing = function (experience, details, resume) {
  var have = {};
  (details || []).forEach(function (d) { have[d[0]] = d[1]; });
  var out = window.EVGO_QUESTIONS.filter(function (q) { return !q.optional && q.skipFor !== experience && !have[q.label]; }).map(function (q) { return q.label; });
  if (!resume || !resume.education) out.push('Work, education, skills and languages');
  return out;
};
