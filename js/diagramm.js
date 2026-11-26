// Schlanke SVG-Diagramme (ohne Bibliothek): gruppierte Säulen und Linien, mit Tooltip (Hover/Tippen).
// Farben kommen aus CSS-Variablen (--serie-1, --serie-2, …), Hell/Dunkel automatisch.

import { euro, esc } from './util.js';

const NS = 'http://www.w3.org/2000/svg';

function kurzEuro(cent) {
  const e = cent / 100;
  if (Math.abs(e) >= 1000) return (e / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' T€';
  return Math.round(e).toLocaleString('de-DE') + ' €';
}

/** "schöne" Achsenschritte */
function skala(min, max, schritte = 4) {
  if (max === min) max = min + 100;
  const roh = (max - min) / schritte;
  const pot = Math.pow(10, Math.floor(Math.log10(roh)));
  const schritt = [1, 2, 2.5, 5, 10].map((f) => f * pot).find((s) => s >= roh);
  const lo = Math.floor(min / schritt) * schritt;
  const hi = Math.ceil(max / schritt) * schritt;
  const ticks = [];
  for (let v = lo; v <= hi + schritt / 2; v += schritt) ticks.push(v);
  return { lo, hi, ticks };
}

/** Diagramm in echter Pixelbreite zeichnen, damit Schrift auf dem iPhone lesbar bleibt */
function breiteVon(el) {
  return Math.max(280, Math.min(900, Math.round(el.clientWidth || 640)));
}

function legende(serien) {
  return `<div class="legende">${serien.map((s, i) => `<span><i style="background:var(--serie-${i + 1})"></i>${esc(s.name)}</span>`).join('')}</div>`;
}

function tooltipEinrichten(huelle, svg, inhalt) {
  const tip = document.createElement('div');
  tip.className = 'diagramm-tip';
  tip.hidden = true;
  huelle.appendChild(tip);
  const zeigen = (ev) => {
    const ziel = ev.target.closest('[data-i]');
    huelle.querySelectorAll('.hervor').forEach((x) => x.classList.remove('hervor'));
    if (!ziel) return (tip.hidden = true);
    const i = Number(ziel.dataset.i);
    huelle.querySelectorAll(`[data-i="${i}"]`).forEach((x) => x.classList.add('hervor'));
    tip.innerHTML = inhalt(i);
    tip.hidden = false;
    const r = huelle.getBoundingClientRect();
    const zr = ziel.getBoundingClientRect();
    let x = zr.left + zr.width / 2 - r.left - tip.offsetWidth / 2;
    x = Math.max(0, Math.min(x, r.width - tip.offsetWidth));
    tip.style.left = x + 'px';
    tip.style.top = Math.max(0, zr.top - r.top - tip.offsetHeight - 6) + 'px';
  };
  svg.addEventListener('pointermove', zeigen);
  svg.addEventListener('pointerdown', zeigen);
  svg.addEventListener('pointerleave', () => {
    tip.hidden = true;
    huelle.querySelectorAll('.hervor').forEach((x) => x.classList.remove('hervor'));
  });
}

function tooltipHtml(titel, zeilen) {
  return `<strong>${esc(titel)}</strong>${zeilen.map(([farbe, name, wert]) => `<div>${farbe ? `<i style="background:${farbe}"></i>` : ''}${esc(name)}<span>${wert}</span></div>`).join('')}`;
}

/**
 * Gruppierte Säulen.
 * @param el      Container
 * @param labels  X-Beschriftungen (z. B. ['Jan', …])
 * @param serien  [{ name, werte: [cent] }]  (max. 3)
 * @param extra   optional (i) => [[farbe|null, name, wertHtml]] für den Tooltip (z. B. Gewinn)
 */
export function saeulen(el, { labels, langLabels, serien, extra }) {
  const B = breiteVon(el), H = 230, L = 48, R = 4, O = 10, U = 26;
  const alle = serien.flatMap((s) => s.werte);
  const { lo, hi, ticks } = skala(Math.min(0, ...alle), Math.max(0, ...alle));
  const y = (v) => O + (H - O - U) * (1 - (v - lo) / (hi - lo));
  const gruppe = (B - L - R) / labels.length;
  const luecke = 2; // 2px Fläche zwischen benachbarten Säulen
  const breite = Math.min(28, (gruppe * 0.72 - luecke * (serien.length - 1)) / serien.length);
  let svg = `<svg viewBox="0 0 ${B} ${H}" class="diagramm" role="img" aria-label="${esc(serien.map((s) => s.name).join(' und '))} je ${labels.length > 4 ? 'Monat' : 'Zeitraum'}">`;
  ticks.forEach((t) => {
    svg += `<line x1="${L}" x2="${B - R}" y1="${y(t)}" y2="${y(t)}" class="${t === 0 ? 'null-linie' : 'gitter'}"/>`;
    svg += `<text x="${L - 6}" y="${y(t) + 4}" class="achse" text-anchor="end">${kurzEuro(t)}</text>`;
  });
  labels.forEach((lab, i) => {
    const gx = L + i * gruppe;
    const start = gx + (gruppe - (breite * serien.length + luecke * (serien.length - 1))) / 2;
    serien.forEach((s, k) => {
      const v = s.werte[i] || 0;
      const x = start + k * (breite + luecke);
      const y0 = y(0), y1 = y(v);
      const h = Math.abs(y1 - y0);
      if (h >= 0.5) {
        // 4px abgerundetes Datenende, an der Nulllinie gerade
        const r = Math.min(4, h, breite / 2);
        const oben = v >= 0;
        const top = oben ? y1 : y0, bot = oben ? y0 : y1;
        const d = oben
          ? `M${x},${bot} V${top + r} Q${x},${top} ${x + r},${top} H${x + breite - r} Q${x + breite},${top} ${x + breite},${top + r} V${bot} Z`
          : `M${x},${top} V${bot - r} Q${x},${bot} ${x + r},${bot} H${x + breite - r} Q${x + breite},${bot} ${x + breite},${bot - r} V${top} Z`;
        svg += `<path d="${d}" fill="var(--serie-${k + 1})" class="marke" data-i="${i}"/>`;
      }
    });
    if (gruppe >= 26 || i % 2 === 0) svg += `<text x="${gx + gruppe / 2}" y="${H - 8}" class="achse" text-anchor="middle">${esc(lab)}</text>`;
    // große, unsichtbare Trefferfläche je Gruppe
    svg += `<rect x="${gx}" y="${O}" width="${gruppe}" height="${H - O - U}" fill="transparent" data-i="${i}"/>`;
  });
  svg += '</svg>';
  el.innerHTML = `${serien.length > 1 ? legende(serien) : ''}<div class="diagramm-huelle">${svg}</div>`;
  tooltipEinrichten(el.querySelector('.diagramm-huelle'), el.querySelector('svg'), (i) =>
    tooltipHtml(langLabels?.[i] || labels[i], [
      ...serien.map((s, k) => [`var(--serie-${k + 1})`, s.name, euro(s.werte[i] || 0)]),
      ...(extra ? extra(i) : []),
    ])
  );
}

/**
 * Linien (z. B. kumulierter Gewinn). Werte null = noch keine Daten (Linie endet).
 */
export function linien(el, { labels, langLabels, serien }) {
  const B = breiteVon(el), H = 210, L = 48, R = 10, O = 12, U = 26;
  const alle = serien.flatMap((s) => s.werte.filter((v) => v !== null));
  const { lo, hi, ticks } = skala(Math.min(0, ...alle), Math.max(0, ...alle));
  const y = (v) => O + (H - O - U) * (1 - (v - lo) / (hi - lo));
  const schritt = (B - L - R) / (labels.length - 1 || 1);
  const x = (i) => L + i * schritt;
  let svg = `<svg viewBox="0 0 ${B} ${H}" class="diagramm" role="img" aria-label="${esc(serien.map((s) => s.name).join(' und '))}">`;
  ticks.forEach((t) => {
    svg += `<line x1="${L}" x2="${B - R}" y1="${y(t)}" y2="${y(t)}" class="${t === 0 ? 'null-linie' : 'gitter'}"/>`;
    svg += `<text x="${L - 6}" y="${y(t) + 4}" class="achse" text-anchor="end">${kurzEuro(t)}</text>`;
  });
  labels.forEach((lab, i) => {
    if (B >= 420 || i % 2 === 0) svg += `<text x="${x(i)}" y="${H - 8}" class="achse" text-anchor="middle">${esc(lab)}</text>`;
  });
  serien.forEach((s, k) => {
    const punkte = s.werte.map((v, i) => (v === null ? null : `${x(i)},${y(v)}`)).filter(Boolean);
    if (punkte.length) svg += `<polyline points="${punkte.join(' ')}" fill="none" stroke="var(--serie-${k + 1})" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" ${k > 0 ? 'stroke-dasharray="5 4"' : ''}/>`;
    // Endpunkt mit Direktbeschriftung
    const letzter = s.werte.reduce((m, v, i) => (v !== null ? i : m), -1);
    if (letzter >= 0) {
      svg += `<circle cx="${x(letzter)}" cy="${y(s.werte[letzter])}" r="4.5" fill="var(--serie-${k + 1})" stroke="var(--flaeche)" stroke-width="2"/>`;
    }
  });
  // Crosshair-Trefferflächen je Monat
  labels.forEach((_, i) => {
    svg += `<line x1="${x(i)}" x2="${x(i)}" y1="${O}" y2="${H - U}" class="fadenkreuz" data-i="${i}"/>`;
    svg += `<rect x="${x(i) - schritt / 2}" y="${O}" width="${schritt}" height="${H - O - U}" fill="transparent" data-i="${i}"/>`;
  });
  svg += '</svg>';
  el.innerHTML = `${legende(serien)}<div class="diagramm-huelle">${svg}</div>`;
  tooltipEinrichten(el.querySelector('.diagramm-huelle'), el.querySelector('svg'), (i) =>
    tooltipHtml(langLabels?.[i] || labels[i], serien.filter((s) => s.werte[i] !== null).map((s) => [`var(--serie-${serien.indexOf(s) + 1})`, s.name, euro(s.werte[i])]))
  );
}

/** Horizontale Balken (eine Reihe, Größenvergleich), z. B. Ausgaben nach Kategorie */
export function balkenListe(el, eintraege, serie = 2) {
  const max = Math.max(1, ...eintraege.map((e) => e.wert));
  el.innerHTML = `<ul class="balkenliste">${eintraege
    .map(
      (e) => `<li><div class="bl-text"><span>${esc(e.name)}</span><strong>${euro(e.wert)}</strong></div>
      <div class="bl-spur"><div style="background:var(--serie-${serie});width:${Math.max(0.5, (e.wert / max) * 100).toFixed(1)}%"></div></div></li>`
    )
    .join('')}</ul>`;
}
