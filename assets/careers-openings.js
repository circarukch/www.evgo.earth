// Job openings shown on careers.html. To add, change or close an opening, edit this list only.
//   id      short unique name        title / team / place / count  shown on the opening
//   about   one-line summary         doing / need                  bullet lists
//   ask     optional extra questions on the form for this job: { label, options: [...] } or { label, hint }
window.EVGO_OPENINGS = [
  {
    id: 'service-engineer-guntur', title: 'Service Engineer', team: 'Energy', place: 'Guntur', count: 1,
    about: 'Keep our charging station running, so every electric bus and vehicle leaves on time.',
    doing: ['Check chargers and electrical panels regularly', 'Find faults, fix them and get chargers back in service quickly', 'Keep a clear record of every service and repair', 'Help drivers and station teams charge safely'],
    need: ['ITI, Diploma or degree in Electrical or Electronics', 'Good knowledge of electrical safety', 'Able to work from Guntur'],
    ask: [
      { label: 'Highest qualification', options: ['ITI', 'Diploma', 'B.Tech / B.E.', 'Other'] }
    ]
  }
];
