// The game's own icons (instead of the phone's emojis, which look different on every phone).
// Drawn on a 24×24 grid with round strokes in currentColor; a few have a fixed fill (the gold of the cup,
// the red of a live dot). icon(name, cls) gives a <span class="gi gi-name"> with the drawing inside.
const S='fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
const GOLD='#e8c35c',GOLD_DARK='#a77b22';
export const ICONS={
 trophy:`<path d="M7 3h10v5a5 5 0 0 1-10 0z" fill="${GOLD}" stroke="${GOLD_DARK}" stroke-width="1.6" stroke-linejoin="round"/><path d="M7 5H4.5a2.5 2.5 0 0 0 2.6 4.4M17 5h2.5a2.5 2.5 0 0 1-2.6 4.4" fill="none" stroke="${GOLD_DARK}" stroke-width="1.6" stroke-linecap="round"/><path d="M12 13v3.5M8.5 21h7l-.8-3.5H9.3z" fill="${GOLD}" stroke="${GOLD_DARK}" stroke-width="1.6" stroke-linejoin="round"/><path d="M10 5.5v2.5" stroke="#fff6d8" stroke-width="1.4" stroke-linecap="round" opacity=".8"/>`,
 check:`<path d="M5 12.5l4.5 4.5L19 7.5" ${S} stroke-width="2.6"/>`,
 cross:`<path d="M6.5 6.5l11 11M17.5 6.5l-11 11" ${S} stroke-width="2.6"/>`,
 play:`<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>`,
 skip:`<path d="M5 6v12l8-6zM13 6v12l6-6" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>`,
 bot:`<rect x="5" y="8" width="14" height="11" rx="3" ${S}/><path d="M12 8V5" ${S}/><circle cx="12" cy="4" r="1.3" fill="currentColor"/><circle cx="9.3" cy="13" r="1.5" fill="currentColor"/><circle cx="14.7" cy="13" r="1.5" fill="currentColor"/><path d="M9.5 16.5h5M3 12.5v2.5M21 12.5v2.5" ${S}/>`,
 ban:`<circle cx="12" cy="12" r="8.5" ${S}/><path d="M6 6l12 12" ${S}/>`,
 out:`<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" ${S}/><path d="M14.5 8l4 4-4 4M18.5 12H9" ${S}/>`,
 cards:`<rect x="3.5" y="6" width="10" height="14" rx="1.8" transform="rotate(-10 8.5 13)" ${S}/><rect x="10" y="4" width="10" height="14" rx="1.8" transform="rotate(8 15 11)" fill="currentColor" fill-opacity=".18" ${S}/><path d="M15 9.5l1.6 2.2L15 14l-1.6-2.3z" fill="currentColor"/>`,
 people:`<circle cx="9" cy="8.5" r="3.2" ${S}/><path d="M3 19.5c.6-3.3 3-5 6-5s5.4 1.7 6 5" ${S}/><circle cx="16.5" cy="7.5" r="2.6" ${S}/><path d="M16.8 13c2.4.2 4 1.7 4.4 4.5" ${S}/>`,
 groups:`<path d="M19 9a7.5 7.5 0 0 0-13.3-2.5M5 15a7.5 7.5 0 0 0 13.3 2.5" ${S}/><path d="M5.2 3.5v3.3h3.3M18.8 20.5v-3.3h-3.3" ${S}/>`,
 swords:`<path d="M4 4l9.5 9.5M20 4l-9.5 9.5" ${S}/><path d="M4 4h3.5L14 10.5M20 4h-3.5L10 10.5" ${S} stroke-width="1.6"/><path d="M11.5 15.5l-4 4M12.5 15.5l4 4M8.5 13l3 3M15.5 13l-3 3" ${S}/>`,
 live:`<circle cx="12" cy="12" r="5" fill="#e5484d"/><circle cx="12" cy="12" r="8.5" fill="none" stroke="#e5484d" stroke-width="1.8" opacity=".45"/>`,
 scroll:`<path d="M7 4h10a2 2 0 0 1 2 2v12.5a2.5 2.5 0 0 1-2.5 2.5H8" ${S}/><path d="M7 4a2 2 0 0 0-2 2v2h4V6a2 2 0 0 0-2-2zM8 21a2.5 2.5 0 0 0 2.5-2.5V17H5.5v1.5A2.5 2.5 0 0 0 8 21z" ${S}/><path d="M11.5 9h4.5M11.5 12.5h4.5" ${S}/>`,
 hourglass:`<path d="M6.5 3h11M6.5 21h11M8 3v3.5c0 2 4 3.5 4 5.5s-4 3.5-4 5.5V21M16 3v3.5c0 2-4 3.5-4 5.5s4 3.5 4 5.5V21" ${S}/><path d="M9.5 19h5l-2.5-2.5z" fill="currentColor"/>`,
 clock:`<circle cx="12" cy="13" r="8" ${S}/><path d="M12 9v4.5l3 2M10 2.5h4" ${S}/>`,
 calendar:`<rect x="4" y="5.5" width="16" height="14.5" rx="2.5" ${S}/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" ${S}/>`,
 watch:`<circle cx="12" cy="12" r="8.5" ${S}/><path d="M12 7.5V12l3 2" ${S}/>`,
 doc:`<rect x="5" y="3" width="14" height="18" rx="2.5" ${S}/><path d="M9 8.5h6M9 12h6M9 15.5h4" ${S}/>`,
 peopleFill:`<circle cx="16.6" cy="8.6" r="2.7" fill="currentColor" opacity=".85"/><path d="M14.6 13.2a6 6 0 0 1 2.1-.4c2.8 0 5 2 5 5.4h-5.1a7.6 7.6 0 0 0-2-5z" fill="currentColor" opacity=".85"/><circle cx="9" cy="8" r="3.4" fill="currentColor"/><path d="M2.3 19.2c0-3.9 3-6.4 6.7-6.4s6.7 2.5 6.7 6.4z" fill="currentColor"/>`,
 laurel:`<path d="M13 21.5C7.5 19 5 13.5 6.5 4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><ellipse cx="4.6" cy="6.5" rx="1.25" ry="2.6" transform="rotate(-25 4.6 6.5)" fill="currentColor"/><ellipse cx="8.6" cy="6.8" rx="1.25" ry="2.6" transform="rotate(35 8.6 6.8)" fill="currentColor"/><ellipse cx="4.4" cy="11" rx="1.25" ry="2.6" transform="rotate(-40 4.4 11)" fill="currentColor"/><ellipse cx="8.4" cy="11.6" rx="1.25" ry="2.6" transform="rotate(40 8.4 11.6)" fill="currentColor"/><ellipse cx="5.6" cy="15.4" rx="1.25" ry="2.6" transform="rotate(-55 5.6 15.4)" fill="currentColor"/><ellipse cx="9.6" cy="15.6" rx="1.25" ry="2.6" transform="rotate(25 9.6 15.6)" fill="currentColor"/><ellipse cx="9" cy="19.6" rx="1.25" ry="2.6" transform="rotate(-70 9 19.6)" fill="currentColor"/>`,
 signal:`<circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M8.5 15.5a5 5 0 0 1 0-7M15.5 8.5a5 5 0 0 1 0 7M5.5 18.5a9.2 9.2 0 0 1 0-13M18.5 5.5a9.2 9.2 0 0 1 0 13" ${S}/>`,
 ticket:`<path d="M4 7.5a1.5 1.5 0 0 1 1.5-1.5h13A1.5 1.5 0 0 1 20 7.5V10a2 2 0 0 0 0 4v2.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 16.5V14a2 2 0 0 0 0-4z" ${S}/><path d="M9 12.2l2 2 4-4.4" ${S}/>`,
 star:`<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z" fill="${GOLD}" stroke="${GOLD_DARK}" stroke-width="1.4" stroke-linejoin="round"/>`,
 salon:`<path d="M3 20.5h18M5 20.5V9l7-5 7 5v11.5" ${S}/><path d="M10 20.5v-5.5h4v5.5" ${S}/><path d="M8.5 11.5h7" ${S}/>`,
 medal:`<path d="M8 3l4 6 4-6" ${S}/><circle cx="12" cy="15" r="5.5" fill="${GOLD}" stroke="${GOLD_DARK}" stroke-width="1.6"/><path d="M12 12.5v5" stroke="${GOLD_DARK}" stroke-width="1.6" stroke-linecap="round"/>`,
 back:`<path d="M15 5l-7 7 7 7" ${S} stroke-width="2.4"/>`,
 chevron:`<path d="M9 5l7 7-7 7" ${S} stroke-width="2.4"/>`,
 arrow:`<path d="M4 12h15M13.5 6.5L19 12l-5.5 5.5" ${S} stroke-width="2.2"/>`,
};
export function iconSvg(name){return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">'+(ICONS[name]||'')+'</svg>';}
export function icon(name,cls=''){
 const span=document.createElement('span');span.className='gi gi-'+name+(cls?' '+cls:'');span.innerHTML=iconSvg(name);return span;
}
