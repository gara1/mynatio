// Avatar disegnati per chi gestisce una nazione. Nel database si salvano solo i numeri:
// si possono aggiungere avatar in fondo all'elenco, senza cambiare l'ordine di quelli esistenti.
(function () {
  "use strict";

  const PEOPLE = [
    { label: "capelli corti castani", skin: "#f1c9a5", hair: "#5b3a21", style: "short", shirt: "#2f4858" },
    { label: "capelli lunghi neri", skin: "#c98d5e", hair: "#1f1a17", style: "long", shirt: "#f4efe6" },
    { label: "capelli ricci neri", skin: "#8a5a3a", hair: "#1b1512", style: "curly", shirt: "#f2c14e" },
    { label: "barba rossa", skin: "#f6d5b8", hair: "#b5502b", style: "short", beard: true, shirt: "#33658a" },
    { label: "capelli grigi raccolti e occhiali", skin: "#eec39f", hair: "#c9ccd0", style: "bun", glasses: true, shirt: "#6b4e71" },
    { label: "velo", skin: "#d9a679", hair: "#2a7f8e", style: "scarf", shirt: "#1f5f6b" },
    { label: "testa rasata e barba nera", skin: "#6f452c", hair: "#17110e", style: "bald", beard: true, shirt: "#e8e4da" },
    { label: "caschetto biondo", skin: "#f8dcc4", hair: "#e0b04b", style: "bob", shirt: "#3d5a80" },
    { label: "berretto", skin: "#e3b087", hair: "#2f3e46", style: "cap", shirt: "#cad2c5" },
    { label: "capelli corti bianchi e occhiali", skin: "#f3cfb0", hair: "#eef0f2", style: "short", glasses: true, shirt: "#4a4e69" },
    { label: "capelli raccolti neri", skin: "#a86f47", hair: "#241a15", style: "bun", shirt: "#f7f3ea" },
    { label: "capelli lunghi rossi", skin: "#fadfca", hair: "#a63f1f", style: "long", shirt: "#386641" }
  ];

  const FRINGE = '<path d="M9.5 13.500C8.7 7 12 4 16 4s7.3 3 6.5 9.500C21.6 10.4 20 8.8 16 8.800s-5.6 1.6-6.5 4.700z"/>';
  // Parti dietro e davanti al viso; prendono il colore dei capelli
  const STYLES = {
    bald: ["", ""],
    short: ["", FRINGE],
    long: ['<path d="M7.5 25V12.500C7.5 7 11 3.5 16 3.500s8.5 3.5 8.5 9V25z"/>', FRINGE],
    bob: ['<path d="M8 19.500v-7.500c0-5 3.5-8.5 8-8.500s8 3.5 8 8.500v7.500z"/>', FRINGE],
    bun: ['<circle cx="16" cy="3.8" r="3.2"/>', FRINGE],
    curly: ['<circle cx="9.5" cy="11" r="4"/><circle cx="22.5" cy="11" r="4"/><circle cx="12" cy="6.5" r="4"/>' +
            '<circle cx="20" cy="6.5" r="4"/><circle cx="16" cy="5" r="4"/>', FRINGE],
    cap: ["", '<path d="M9.3 11C9.3 6.5 12 4 16 4s6.7 2.5 6.7 6.200h3.600V12H9.300z"/>'],
    scarf: ['<path d="M7 27V13c0-6 3.8-9.8 9-9.800S25 7 25 13v14z"/>',
            '<path d="M9 14.500C9 8 12 5 16 5s7 3 7 9.500c-.8-3.6-2.6-5-7-5s-6.2 1.4-7 5z"/><path d="M9 18c2.5 4 11.5 4 14 0l2.5 8h-19z"/>']
  };

  function personSvg(p) {
    const [back, front] = STYLES[p.style];
    const beard = '<path d="M9.9 14.500c0 5 2.6 7.7 6.1 7.700s6.1-2.7 6.1-7.700c-1.2 2-2.6 2.3-6.1 2.300s-4.9-.3-6.1-2.300z"/>';
    return '<g fill="' + p.hair + '">' + back + "</g>" +
      '<path fill="' + p.shirt + '" d="M4 33c0-7 5-10.5 12-10.500S28 26 28 33z"/>' +
      '<g fill="' + p.skin + '"><path d="M13 18h6v5.500a3 3 0 0 1-6 0z"/><ellipse cx="16" cy="13.5" rx="6.2" ry="7"/></g>' +
      '<g fill="' + p.hair + '">' + (p.beard ? beard : "") + front + "</g>" +
      '<g fill="#1c2a39"><circle cx="13.5" cy="13.6" r=".9"/><circle cx="18.5" cy="13.6" r=".9"/></g>' +
      '<path d="M14 17.700q2 1.5 4 0" fill="none" stroke="' + (p.beard ? "#fff" : "#1c2a39") + '" stroke-width=".9" stroke-linecap="round"/>' +
      (p.glasses ? '<path d="M15.3 13.600h1.4" stroke="#1c2a39" stroke-width=".8"/><g fill="none" stroke="#1c2a39" stroke-width=".8">' +
        '<circle cx="13.2" cy="13.6" r="2.2"/><circle cx="18.8" cy="13.6" r="2.2"/></g>' : "");
  }

  // Figura neutra per le nazioni senza avatar
  const NEUTRAL = '<g fill="#fff" fill-opacity=".9"><circle cx="16" cy="12.5" r="6"/><path d="M4.5 33c0-8 5-12 11.5-12s11.5 4 11.5 12z"/></g>';

  const wrap = (inner) => '<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">' + inner + "</svg>";

  window.MYNATIO_AVATARS = {
    count: PEOPLE.length,
    label: (n) => PEOPLE[n - 1].label,
    svg: (n) => wrap(PEOPLE[n - 1] ? personSvg(PEOPLE[n - 1]) : NEUTRAL)
  };
})();
