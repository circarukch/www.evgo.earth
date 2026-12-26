// Job openings shown on careers.html. To add, change or close an opening, edit this list only.
//   id        short unique name          title / team / count   shown in the dropdown and box heading
//   headline  bold opening line          intro                  text under it
//   lists     one or two titled lists: { title, items } for bullets, or { title, text } for a sentence
//   closing   text at the end            call                   last bold line
//   offer     where the job offer letter starts from (applications page): { place, duties }, one duty per line
//   skills    skills the applicant can tap in the form (they can always type others)
window.EVGO_OPENINGS = [
  {
    id: 'service-engineer', title: 'Service Engineer', team: 'EV Buses & EV Chargers', count: 1,
    headline: 'WE DON’T WAIT FOR BREAKDOWNS. WE STAY AHEAD OF THEM.',
    intro: 'Introducing the EVGO RAPID SERVICE SQUAD. We’re looking for experienced EV Bus Service Engineers to join our growing operations team.',
    lists: [
      { title: 'We need people who', items: [
        'Know electric buses inside out',
        'Have strong hands-on troubleshooting and diagnostic experience',
        'Believe in preventive maintenance over reactive repairs',
        'Work with urgency, ownership and an aggressive problem-solving mindset',
        'Don’t wait for a problem to escalate before taking action'
      ] },
      { title: 'Where you will work', text: 'You will operate from our Guntur hub, with your work extending along our routes from Guntur and Eluru to Hyderabad.' }
    ],
    closing: 'Our philosophy is simple: Prevention is better than cure. Every kilometre matters. Every minute of uptime counts. If you have the experience, the technical confidence and the drive to be part of a fast-moving EV mobility ecosystem, we want to hear from you.',
    call: 'Ready to join the Rapid Service Squad?',
    offer: {
      place: 'Guntur hub, with work along our routes from Guntur and Eluru to Hyderabad',
      duties: 'Service and repair electric buses and EV chargers, with hands-on troubleshooting and diagnosis.\nPut preventive maintenance ahead of reactive repairs.\nAct with urgency and ownership, and solve problems before they escalate.'
    },
    skills: ['EV bus servicing', 'High-voltage systems', 'Battery and BMS', 'Motor and controller', 'DC fast chargers', 'AC chargers',
      'Fault diagnostics', 'Preventive maintenance', 'Air brakes and suspension', 'Bus air conditioning', 'Electrical wiring']
  }
];
