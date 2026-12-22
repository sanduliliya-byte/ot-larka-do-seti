// Hand-drawn SVG art for the game world.
//
// Everything here is inline SVG rather than emoji: emoji render differently on every
// platform and cannot be recoloured or resized consistently. The style is deliberately
// simple — a few shapes, one accent highlight, no outlines thinner than 1.5px — so it
// reads at 20px and still looks drawn rather than generated.
//
// To replace any picture, swap the matching entry in PRODUCT_ART. The component only
// needs a viewBox of 0 0 32 32 and a <g> it can colour.

export interface ArtDef {
  /** viewBox is always "0 0 32 32". */
  body: string;
}

/** The shopper kinds the scene can draw. Mirrors CustomerKind in the domain. */
export type CustomerPerson =
  | 'man' | 'woman' | 'child' | 'senior' | 'homeless' | 'drunk';

/**
 * The moods a shopper can carry over their head. Mirrors CustomerOutcome in the
 * domain: 'served' is a happy face, 'partial' a straight mouth, 'empty' a sad one.
 */
export type CustomerMood = 'served' | 'partial' | 'empty';

/**
 * A round face, drawn rather than typed: an emoji depends on the platform and
 * cannot be tinted to match the scene.
 *
 * The faces are drawn for a 20px bubble, so every feature is thick on purpose:
 * eyes are filled dots with a highlight, brows carry the mood, and the mouth is
 * a wide stroke. Thin lines disappear at scene size.
 */
export function faceSvg(mood: CustomerMood): string {
  // Brows do the heavy lifting: raised for a happy face, level for a neutral one,
  // tilted inwards for a sad one.
  const brows =
    mood === 'served'
      ? `<path d="M7.4 9.2Q9.6 7.4 11.8 9" stroke="#5a4410" stroke-width="1.5" fill="none" stroke-linecap="round"/>
         <path d="M16.2 9Q18.4 7.4 20.6 9.2" stroke="#5a4410" stroke-width="1.5" fill="none" stroke-linecap="round"/>`
      : mood === 'partial'
        ? `<path d="M7.6 8.6H11.6M16.4 8.6H20.4" stroke="#5a4410" stroke-width="1.5" stroke-linecap="round"/>`
        : `<path d="M7.4 7.8 11.6 9.6M20.6 7.8 16.4 9.6" stroke="#5a4410" stroke-width="1.5" stroke-linecap="round"/>`;

  const eyes =
    mood === 'served'
      ? `<path d="M8 12.6Q9.8 10.4 11.6 12.6" stroke="#5a4410" stroke-width="1.7" fill="none" stroke-linecap="round"/>
         <path d="M16.4 12.6Q18.2 10.4 20 12.6" stroke="#5a4410" stroke-width="1.7" fill="none" stroke-linecap="round"/>`
      : `<circle cx="9.8" cy="12.4" r="1.7" fill="#5a4410"/>
         <circle cx="18.2" cy="12.4" r="1.7" fill="#5a4410"/>
         <circle cx="10.4" cy="11.8" r="0.6" fill="#fff" opacity=".85"/>
         <circle cx="18.8" cy="11.8" r="0.6" fill="#fff" opacity=".85"/>`;

  const mouth =
    mood === 'served'
      ? `<path d="M8.4 16.2Q12 20.8 15.6 16.2" stroke="#5a4410" stroke-width="2" fill="none" stroke-linecap="round"/>`
      : mood === 'partial'
        ? `<path d="M8.8 17.4H15.2" stroke="#5a4410" stroke-width="2" stroke-linecap="round"/>`
        : `<path d="M8.6 19.2Q12 15.4 15.4 19.2" stroke="#5a4410" stroke-width="2" fill="none" stroke-linecap="round"/>`;

  // A tear only for the shopper who came for goods and found empty shelves.
  const tear =
    mood === 'empty'
      ? `<path d="M18.4 14.6c.9 1.2 1.4 2 1.4 2.7a1.4 1.4 0 0 1-2.8 0c0-.7.5-1.5 1.4-2.7z" fill="#7cc4f5"/>`
      : '';

  return `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
    <circle cx="12" cy="12" r="10.4" fill="#ffd75e" stroke="#a8760a" stroke-width="1.6"/>
    <ellipse cx="9.4" cy="7.4" rx="5.6" ry="3.4" fill="#fff" opacity=".22"
      transform="rotate(-22 9.4 7.4)"/>
    ${brows}
    ${eyes}
    ${mouth}
    ${tear}
  </svg>`;
}

/** A coin with the rouble sign: the shopper paid. */
export function coinSvg(): string {
  return `<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
    <circle cx="12" cy="12" r="10.4" fill="#4ec97a" stroke="#146c33" stroke-width="1.8"/>
    <circle cx="12" cy="12" r="7.6" fill="none" stroke="#a8ecc2" stroke-width="1.2" opacity=".75"/>
    <path d="M9.6 6.4v11.2M9.6 6.4h3.4a3 3 0 0 1 0 6H9.6M8 14.4h5.6"
      stroke="#0d3f21" stroke-width="2.1" fill="none" stroke-linecap="round"/>
  </svg>`;
}

/**
 * Product icons, keyed by product id. Products without an entry fall back to a
 * generic crate, so a new catalogue item never renders as an empty box.
 */
export const PRODUCT_ART: Record<string, ArtDef> = {
  bread: {
    body: `<path d="M5 13c0-4 4-6 11-6s11 2 11 6c0 3-2 5-4 6H9c-2-1-4-3-4-6z" fill="#d9a05b"/>
           <path d="M9 13c2-2 5-3 7-3s5 1 7 3" stroke="#b87f3e" stroke-width="1.6" fill="none" stroke-linecap="round"/>
           <path d="M9 19h14v3a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2z" fill="#c48f4f"/>`,
  },
  milk: {
    body: `<path d="M11 5h10v4l3 5v13a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V14l3-5z" fill="#eef3f8"/>
           <path d="M11 5h10v3H11z" fill="#4da3ff"/>
           <rect x="12" y="16" width="8" height="7" rx="1" fill="#4da3ff" opacity=".55"/>`,
  },
  water: {
    body: `<path d="M13 4h6v3l2 3v17a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2V10l2-3z" fill="#bfe4ff"/>
           <path d="M11 15h10v9a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2z" fill="#7cc4f5"/>
           <rect x="12" y="6" width="8" height="3" rx="1" fill="#2f7fc4"/>`,
  },
  soda: {
    body: `<path d="M11 8h10v17a3 3 0 0 1-3 3h-4a3 3 0 0 1-3-3z" fill="#8ed08a"/>
           <path d="M11 8h10v5H11z" fill="#5aa856"/>
           <rect x="13" y="3" width="6" height="5" rx="1" fill="#c9d4de"/>
           <circle cx="16" cy="19" r="2.5" fill="#fff" opacity=".5"/>`,
  },
  sparkling: {
    body: `<path d="M11 8h10v17a3 3 0 0 1-3 3h-4a3 3 0 0 1-3-3z" fill="#7fb3e8"/>
           <path d="M11 8h10v5H11z" fill="#3f77b5"/>
           <rect x="13" y="3" width="6" height="5" rx="1" fill="#c9d4de"/>
           <circle cx="14" cy="18" r="1.4" fill="#fff" opacity=".7"/>
           <circle cx="18" cy="22" r="1.1" fill="#fff" opacity=".7"/>`,
  },
  sugar: {
    body: `<path d="M8 11h16l-2 16H10z" fill="#f2f5f8"/>
           <path d="M8 11h16l-.4 3H8.4z" fill="#c9d4de"/>
           <path d="M13 17h6v6h-6z" fill="#9fb4c8" opacity=".5"/>`,
  },
  tea: {
    body: `<rect x="8" y="9" width="16" height="17" rx="2" fill="#c2543f"/>
           <rect x="8" y="9" width="16" height="4" rx="2" fill="#9c3f2e"/>
           <path d="M13 17h6M13 20h4" stroke="#f2d9a8" stroke-width="1.6" stroke-linecap="round"/>`,
  },
  eggs: {
    body: `<ellipse cx="12" cy="18" rx="5" ry="6.5" fill="#f6efdf"/>
           <ellipse cx="20" cy="18" rx="5" ry="6.5" fill="#efe4cd"/>
           <ellipse cx="12" cy="16" rx="2" ry="2.5" fill="#fff" opacity=".7"/>`,
  },
  cheese: {
    body: `<path d="M6 20 20 7l6 4v11z" fill="#f2c14e"/>
           <path d="M6 20 20 7l6 4-14 13z" fill="#ffd970"/>
           <circle cx="13" cy="18" r="1.6" fill="#d9a13a"/>
           <circle cx="19" cy="16" r="1.2" fill="#d9a13a"/>`,
  },
  cookies: {
    body: `<circle cx="16" cy="16" r="10" fill="#d9a05b"/>
           <circle cx="13" cy="13" r="1.5" fill="#7a4a22"/>
           <circle cx="19" cy="15" r="1.5" fill="#7a4a22"/>
           <circle cx="15" cy="19" r="1.5" fill="#7a4a22"/>`,
  },
  soap: {
    body: `<rect x="7" y="12" width="18" height="12" rx="4" fill="#a8d8ea"/>
           <rect x="7" y="12" width="18" height="4" rx="2" fill="#cfeaf6"/>
           <circle cx="23" cy="9" r="2" fill="#e8f6fc" opacity=".8"/>`,
  },
  coffee: {
    body: `<path d="M8 10h14v10a7 7 0 0 1-14 0z" fill="#8a5a3b"/>
           <path d="M22 12h3a3 3 0 0 1 0 6h-3z" fill="none" stroke="#8a5a3b" stroke-width="2"/>
           <path d="M8 10h14v3H8z" fill="#6b4229"/>
           <path d="M12 6c1-1.5 0-2.5 0-2.5M16 6c1-1.5 0-2.5 0-2.5" stroke="#c9d4de" stroke-width="1.4" fill="none" stroke-linecap="round"/>`,
  },
  loaf: {
    body: `<path d="M4 17c0-4 5-7 12-7s12 3 12 7c0 3-3 5-6 5H10c-3 0-6-2-6-5z" fill="#e0b072"/>
           <path d="M10 13c2 2 4 3 6 3s4-1 6-3" stroke="#b8863f" stroke-width="1.5" fill="none" stroke-linecap="round"/>`,
  },
  candy: {
    body: `<circle cx="16" cy="16" r="7" fill="#e86a8f"/>
           <path d="M9 16 4 12v8zM23 16l5-4v8z" fill="#f2a3bd"/>
           <path d="M13 13c1.5-1 4-1 6 0" stroke="#fff" stroke-width="1.5" fill="none" opacity=".7"/>`,
  },
  pasta: {
    body: `<path d="M7 10h18v12a4 4 0 0 1-4 4H11a4 4 0 0 1-4-4z" fill="#f0d9a8"/>
           <path d="M10 10v16M14 10v16M18 10v16M22 10v16" stroke="#d9b978" stroke-width="1.4"/>
           <rect x="7" y="10" width="18" height="3" fill="#c9a35f"/>`,
  },
  butter: {
    body: `<rect x="6" y="13" width="20" height="11" rx="1.5" fill="#f7e08a"/>
           <path d="M6 13h20v3H6z" fill="#e8cc6a"/>
           <path d="M20 8h6v5h-6z" fill="#f7e08a" opacity=".7"/>`,
  },
  sausage: {
    body: `<path d="M8 20c0-6 4-10 8-10s8 4 8 10c0 3-2 5-4 5H12c-2 0-4-2-4-5z" fill="#c96a5c"/>
           <path d="M11 15c2-2 8-2 10 0" stroke="#a34b3e" stroke-width="1.6" fill="none"/>
           <path d="M16 10V6" stroke="#a34b3e" stroke-width="2" stroke-linecap="round"/>`,
  },
  juice: {
    body: `<path d="M10 6h12v20a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2z" fill="#f0a03c"/>
           <path d="M10 6h12v4H10z" fill="#d9862a"/>
           <path d="M18 3l4 3" stroke="#c9d4de" stroke-width="2" stroke-linecap="round"/>
           <circle cx="16" cy="17" r="2.5" fill="#fff" opacity=".45"/>`,
  },
  beer: {
    body: `<path d="M11 8h8v18a3 3 0 0 1-3 3h-2a3 3 0 0 1-3-3z" fill="#6b4a2a"/>
           <path d="M11 8h8v6h-8z" fill="#f2c14e"/>
           <rect x="12" y="4" width="6" height="4" rx="1" fill="#c9d4de"/>
           <path d="M19 13h3a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-3" fill="none" stroke="#6b4a2a" stroke-width="2"/>`,
  },
  vodka: {
    body: `<path d="M13 4h6v5l2 4v14a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2V13l2-4z" fill="#dfeef7"/>
           <path d="M11 16h10v10a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2z" fill="#c3dcec" opacity=".8"/>
           <rect x="12" y="6" width="8" height="3" rx="1" fill="#9fb4c8"/>
           <path d="M13 19h6" stroke="#fff" stroke-width="1.5" opacity=".8"/>`,
  },
  wine: {
    body: `<path d="M13 4h6v6c2 2 3 4 3 7v10a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2V17c0-3 1-5 3-7z" fill="#3f7a4d"/>
           <rect x="12" y="17" width="8" height="7" fill="#f2f5f8" opacity=".85"/>
           <rect x="13" y="4" width="6" height="3" fill="#9c3f2e"/>`,
  },
  meat: {
    body: `<path d="M7 18c0-6 5-10 11-10 5 0 8 3 8 7 0 5-4 9-9 9-6 0-10-2-10-6z" fill="#c9524f"/>
           <path d="M11 17c1-3 4-5 7-5" stroke="#e88b88" stroke-width="2" fill="none" stroke-linecap="round"/>
           <circle cx="22" cy="22" r="3" fill="#f2f5f8"/>`,
  },
  chicken: {
    body: `<path d="M10 20c0-5 4-9 9-9 4 0 6 3 6 6s-2 6-6 6h-6a3 3 0 0 1-3-3z" fill="#e0b072"/>
           <path d="M25 17c2-1 3 1 2 2l-3 2" fill="#f2f5f8"/>
           <circle cx="17" cy="16" r="1.5" fill="#b8863f"/>`,
  },
  beef: {
    body: `<path d="M6 16c0-5 5-8 11-8s9 3 9 7-4 8-10 8-10-3-10-7z" fill="#a83b3b"/>
           <path d="M10 15c2-2 5-3 8-2" stroke="#d9736f" stroke-width="2" fill="none" stroke-linecap="round"/>
           <path d="M12 20h8" stroke="#e8c9c7" stroke-width="1.6" stroke-linecap="round"/>`,
  },
  fish: {
    body: `<path d="M5 16c4-6 10-8 15-6 3 1 5 3 6 6-1 3-3 5-6 6-5 2-11 0-15-6z" fill="#7fb3e8"/>
           <path d="M26 16l4-4v8z" fill="#5a92cc"/>
           <circle cx="11" cy="14" r="1.5" fill="#1f3d5c"/>
           <path d="M16 12c2 2 2 6 0 8" stroke="#5a92cc" stroke-width="1.5" fill="none"/>`,
  },
  frozen: {
    body: `<rect x="7" y="9" width="18" height="16" rx="2" fill="#bfe4ff"/>
           <path d="M16 11v12M11 13l10 8M21 13l-10 8" stroke="#4da3ff" stroke-width="1.5" stroke-linecap="round"/>`,
  },
  rice: {
    body: `<path d="M7 14h18l-2 12H9z" fill="#f2f5f8"/>
           <path d="M7 14h18l-.5 3H7.5z" fill="#c9d4de"/>
           <circle cx="13" cy="20" r="1" fill="#9fb4c8"/><circle cx="17" cy="22" r="1" fill="#9fb4c8"/>
           <circle cx="19" cy="19" r="1" fill="#9fb4c8"/>`,
  },
  buckwheat: {
    body: `<path d="M7 14h18l-2 12H9z" fill="#d9c39a"/>
           <path d="M7 14h18l-.5 3H7.5z" fill="#b89f72"/>
           <circle cx="14" cy="20" r="1.2" fill="#8a6f42"/><circle cx="18" cy="21" r="1.2" fill="#8a6f42"/>`,
  },
  yogurt: {
    body: `<path d="M10 9h12l-1.5 17a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2z" fill="#f2f5f8"/>
           <path d="M10 9h12v3H10z" fill="#e86a8f"/>
           <path d="M12 16h8v6h-8z" fill="#f2a3bd" opacity=".6"/>`,
  },
  chocolate: {
    body: `<rect x="8" y="8" width="16" height="18" rx="1.5" fill="#6b4229"/>
           <path d="M8 14h16M8 20h16M16 8v18" stroke="#4a2c1a" stroke-width="1.4"/>`,
  },
  toothpaste: {
    body: `<rect x="6" y="14" width="18" height="7" rx="3" fill="#4da3ff"/>
           <path d="M24 15h3v5h-3z" fill="#c9d4de"/>
           <path d="M9 17h8" stroke="#fff" stroke-width="1.5" stroke-linecap="round" opacity=".7"/>`,
  },
  shampoo: {
    body: `<path d="M12 10h8v16a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2z" fill="#8ed08a"/>
           <rect x="14" y="5" width="4" height="5" rx="1" fill="#5aa856"/>
           <path d="M13 15h6" stroke="#fff" stroke-width="1.5" opacity=".6"/>`,
  },
};

/** Fallback for catalogue items without art yet. */
export const GENERIC_ART = `<rect x="7" y="10" width="18" height="16" rx="2" fill="#c9d4de"/>
  <path d="M7 15h18M16 10v16" stroke="#9fb4c8" stroke-width="1.5"/>`;

/**
 * Wraps a body of SVG shapes in a document element.
 *
 * The registry stores bodies only, so the viewBox lives in one place and every
 * consumer can size the picture with CSS instead of repeating width/height.
 */
function wrap(body: string, viewBox = '0 0 32 32'): string {
  return `<svg viewBox="${viewBox}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
}

export function productArt(id: string): string {
  return wrap((PRODUCT_ART[id] ?? { body: GENERIC_ART }).body);
}

/**
 * A shopper. Each kind has its own silhouette, coat colour and prop, so a crowd of
 * ten reads as ten different people rather than one person copied ten times.
 * Deliberately faceless beyond hints: at scene scale, a full face is noise.
 */
export function personSvg(kind: CustomerPerson): string {
  const shadow = `<ellipse cx="16" cy="42" rx="7" ry="1.8" fill="#000" opacity=".22"/>`;

  if (kind === 'child') {
    return `<svg viewBox="0 0 32 44" xmlns="http://www.w3.org/2000/svg">
      ${shadow}
      <circle cx="16" cy="17" r="5.4" fill="#f0c9a8"/>
      <path d="M10.5 15c1-5 10-5 11 0z" fill="#c9524f"/>
      <path d="M11 23c0-1.6 1.8-2.6 5-2.6s5 1 5 2.6v9a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2z" fill="#f2c14e"/>
      <path d="M13 33v7M19 33v7" stroke="#4a5570" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M11 25l-2 7M21 25l2 7" stroke="#f2c14e" stroke-width="2.4" stroke-linecap="round"/>
      <rect x="19" y="22" width="6" height="8" rx="2" fill="#8ed08a"/>
    </svg>`;
  }

  if (kind === 'senior') {
    return `<svg viewBox="0 0 32 44" xmlns="http://www.w3.org/2000/svg">
      ${shadow}
      <circle cx="16" cy="10" r="5" fill="#e8c39e"/>
      <path d="M10.6 9c.6-4.6 10.2-4.6 10.8 0z" fill="#dfe6ee"/>
      <path d="M10 17c0-2 2-3 6-3s6 1 6 3v12a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2z" fill="#7a8ba3"/>
      <path d="M13 31v9M19 31v9" stroke="#5a6478" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M10 19l-2 8" stroke="#7a8ba3" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M22 19l1 7" stroke="#7a8ba3" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M23 26v14" stroke="#c9a35f" stroke-width="2" stroke-linecap="round"/>
      <path d="M23 26c1.6 0 2.4-1 2.4-2" stroke="#c9a35f" stroke-width="2" fill="none"/>
    </svg>`;
  }

  if (kind === 'homeless') {
    return `<svg viewBox="0 0 32 44" xmlns="http://www.w3.org/2000/svg">
      ${shadow}
      <circle cx="16" cy="10" r="5" fill="#d8b18c"/>
      <path d="M9.6 10c0-5 12.8-5 12.8 0z" fill="#5a4a3a"/>
      <path d="M11 13c1 3 9 3 10 0v3c-1 3-9 3-10 0z" fill="#6b5844"/>
      <path d="M9.6 17c0-2 2.2-3 6.4-3s6.4 1 6.4 3v13a2 2 0 0 1-2 2h-8.8a2 2 0 0 1-2-2z" fill="#6b5844"/>
      <path d="M12 16l2 16M20 16l-2 16" stroke="#5a4a3a" stroke-width="1.4" fill="none"/>
      <path d="M13 32v8M19 32v8" stroke="#4a4238" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M9.6 19l-2 8M22.4 19l2 8" stroke="#6b5844" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M23 26c3 0 4 2 4 5s-1 5-4 5z" fill="#8a7f6a"/>
    </svg>`;
  }

  if (kind === 'drunk') {
    return `<svg viewBox="0 0 32 44" xmlns="http://www.w3.org/2000/svg">
      ${shadow}
      <circle cx="16" cy="10" r="5" fill="#e0a97e"/>
      <path d="M10.4 8.6c1.6-3.6 9.6-3.6 11.2 0l-2 .6-1.6-1.4-2 1.4-2-1.4-1.6 1.4z" fill="#4a3a2a"/>
      <path d="M11.6 13.6c1.4 1.6 7.4 1.6 8.8 0" stroke="#b9614f" stroke-width="1.6" fill="none"/>
      <path d="M10 17c0-2 2-3 6-3s6 1 6 3v12a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2z" fill="#5a6478"/>
      <path d="M13 31v9M19 31v9" stroke="#3f4757" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M10 19l-2 8" stroke="#5a6478" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M22 19l2 6" stroke="#5a6478" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M23 25h3v6h-3z" fill="#5aa856"/>
      <path d="M24 25v-3h1v3" fill="#5aa856"/>
    </svg>`;
  }

  if (kind === 'woman') {
    return `<svg viewBox="0 0 32 44" xmlns="http://www.w3.org/2000/svg">
      ${shadow}
      <circle cx="16" cy="10" r="5" fill="#f0c9a8"/>
      <path d="M10 12c-1-7 12-8 12 0 0 2-1 3-1 3l-.6-4c-2 1.6-7 1.6-9.8 0L10 15s-1-1-1-3z" fill="#7a4a22"/>
      <path d="M10.4 17c0-2 2-3 5.6-3s5.6 1 5.6 3l1.4 12h-14z" fill="#e86a8f"/>
      <path d="M13 29v11M19 29v11" stroke="#b8496b" stroke-width="3" stroke-linecap="round"/>
      <path d="M10.4 19l-2 8M21.6 19l2 8" stroke="#e86a8f" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M22 26h5v6h-5z" fill="#a78bfa"/>
    </svg>`;
  }

  return `<svg viewBox="0 0 32 44" xmlns="http://www.w3.org/2000/svg">
    ${shadow}
    <circle cx="16" cy="10" r="5" fill="#f0c9a8"/>
    <path d="M10.6 8.4c1-4.4 9.8-4.4 10.8 0z" fill="#3a3026"/>
    <path d="M10 16c0-2 2-3 6-3s6 1 6 3v12a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2z" fill="#4da3ff"/>
    <path d="M13 30v10M19 30v10" stroke="#2f6fb5" stroke-width="3.4" stroke-linecap="round"/>
    <path d="M10 18l-2 9M22 18l2 9" stroke="#4da3ff" stroke-width="2.6" stroke-linecap="round"/>
  </svg>`;
}

/**
 * The shop building. `stage` changes the silhouette: a kiosk is a hut with an awning,
 * a shop gets a window and a door, a supermarket a second floor, the chain a facade
 * with lit signage.
 */
export function buildingSvg(stage: 'kiosk' | 'shop' | 'supermarket' | 'chain'): string {
  const common = `
    <defs>
      <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#3a465e"/><stop offset="1" stop-color="#2a3245"/>
      </linearGradient>
      <linearGradient id="glass" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#8fd4ff" stop-opacity=".85"/>
        <stop offset="1" stop-color="#4a7fb5" stop-opacity=".55"/>
      </linearGradient>
    </defs>`;

  if (stage === 'kiosk') {
    return `<svg viewBox="0 0 220 150" xmlns="http://www.w3.org/2000/svg">${common}
      <rect x="40" y="52" width="140" height="86" rx="3" fill="url(#wall)"/>
      <rect x="40" y="52" width="140" height="6" fill="#1f2635"/>
      <path d="M32 52h156l-12-18H44z" fill="#c9524f"/>
      <path d="M32 52h156l-3-5H35z" fill="#9c3f2e"/>
      <rect x="58" y="70" width="52" height="42" rx="2" fill="url(#glass)"/>
      <rect x="58" y="70" width="52" height="42" rx="2" fill="none" stroke="#1f2635" stroke-width="2"/>
      <path d="M84 70v42M58 91h52" stroke="#1f2635" stroke-width="1.6"/>
      <rect x="126" y="76" width="34" height="62" rx="2" fill="#4a5570"/>
      <circle cx="152" cy="108" r="2.2" fill="#f2c14e"/>
      <rect x="52" y="128" width="116" height="10" rx="2" fill="#1f2635"/>
      <rect x="66" y="30" width="88" height="16" rx="3" fill="#f2c14e"/>
      <text x="110" y="42" font-family="system-ui,sans-serif" font-size="11" font-weight="700"
        text-anchor="middle" fill="#2a3245">ЛАРЁК</text>
    </svg>`;
  }

  if (stage === 'shop') {
    return `<svg viewBox="0 0 220 150" xmlns="http://www.w3.org/2000/svg">${common}
      <rect x="20" y="40" width="180" height="98" rx="3" fill="url(#wall)"/>
      <rect x="20" y="40" width="180" height="6" fill="#1f2635"/>
      <path d="M14 40h192l-10-16H24z" fill="#4da3ff"/>
      <rect x="34" y="62" width="66" height="46" rx="2" fill="url(#glass)"/>
      <rect x="34" y="62" width="66" height="46" rx="2" fill="none" stroke="#1f2635" stroke-width="2"/>
      <path d="M67 62v46M34 85h66" stroke="#1f2635" stroke-width="1.6"/>
      <rect x="120" y="62" width="66" height="46" rx="2" fill="url(#glass)"/>
      <rect x="120" y="62" width="66" height="46" rx="2" fill="none" stroke="#1f2635" stroke-width="2"/>
      <path d="M153 62v46M120 85h66" stroke="#1f2635" stroke-width="1.6"/>
      <rect x="92" y="96" width="36" height="42" rx="2" fill="#4a5570"/>
      <circle cx="122" cy="118" r="2.2" fill="#f2c14e"/>
      <rect x="30" y="118" width="52" height="8" rx="2" fill="#2a3245"/>
      <rect x="138" y="118" width="52" height="8" rx="2" fill="#2a3245"/>
      <rect x="60" y="18" width="100" height="16" rx="3" fill="#4da3ff"/>
      <text x="110" y="30" font-family="system-ui,sans-serif" font-size="11" font-weight="700"
        text-anchor="middle" fill="#0f1420">МАГАЗИН</text>
    </svg>`;
  }

  if (stage === 'supermarket') {
    return `<svg viewBox="0 0 220 150" xmlns="http://www.w3.org/2000/svg">${common}
      <rect x="10" y="26" width="200" height="112" rx="3" fill="url(#wall)"/>
      <rect x="10" y="26" width="200" height="7" fill="#1f2635"/>
      <rect x="10" y="70" width="200" height="5" fill="#1f2635" opacity=".6"/>
      <g>
        <rect x="24" y="40" width="40" height="24" rx="2" fill="url(#glass)"/>
        <rect x="72" y="40" width="40" height="24" rx="2" fill="url(#glass)"/>
        <rect x="120" y="40" width="40" height="24" rx="2" fill="url(#glass)"/>
        <rect x="168" y="40" width="28" height="24" rx="2" fill="url(#glass)"/>
      </g>
      <g>
        <rect x="24" y="84" width="52" height="30" rx="2" fill="url(#glass)"/>
        <rect x="84" y="84" width="52" height="30" rx="2" fill="url(#glass)"/>
        <rect x="144" y="84" width="52" height="30" rx="2" fill="url(#glass)"/>
      </g>
      <rect x="96" y="112" width="34" height="26" rx="2" fill="#4a5570"/>
      <circle cx="124" cy="126" r="2" fill="#f2c14e"/>
      <path d="M14 26h192l-8-12H22z" fill="#8ed08a"/>
      <rect x="58" y="2" width="104" height="14" rx="3" fill="#8ed08a"/>
      <text x="110" y="13" font-family="system-ui,sans-serif" font-size="10" font-weight="700"
        text-anchor="middle" fill="#0f1420">СУПЕРМАРКЕТ</text>
    </svg>`;
  }

  return `<svg viewBox="0 0 220 150" xmlns="http://www.w3.org/2000/svg">${common}
    <rect x="4" y="16" width="212" height="122" rx="3" fill="url(#wall)"/>
    <rect x="4" y="16" width="212" height="7" fill="#1f2635"/>
    <g>
      <rect x="18" y="32" width="34" height="26" rx="2" fill="url(#glass)"/>
      <rect x="60" y="32" width="34" height="26" rx="2" fill="url(#glass)"/>
      <rect x="102" y="32" width="34" height="26" rx="2" fill="url(#glass)"/>
      <rect x="144" y="32" width="34" height="26" rx="2" fill="url(#glass)"/>
      <rect x="186" y="32" width="20" height="26" rx="2" fill="url(#glass)"/>
    </g>
    <g>
      <rect x="18" y="72" width="46" height="32" rx="2" fill="url(#glass)"/>
      <rect x="72" y="72" width="46" height="32" rx="2" fill="url(#glass)"/>
      <rect x="126" y="72" width="46" height="32" rx="2" fill="url(#glass)"/>
      <rect x="180" y="72" width="26" height="32" rx="2" fill="url(#glass)"/>
    </g>
    <rect x="94" y="108" width="42" height="30" rx="2" fill="#4a5570"/>
    <circle cx="128" cy="124" r="2" fill="#f2c14e"/>
    <rect x="4" y="4" width="212" height="14" rx="3" fill="#f2c14e"/>
    <text x="110" y="15" font-family="system-ui,sans-serif" font-size="10" font-weight="700"
      text-anchor="middle" fill="#2a3245">ТОРГОВАЯ СЕТЬ</text>
  </svg>`;
}

/** Small pictograms for the UI. */
export const ICON_ART: Record<string, string> = {
  rent: `<path d="M4 14 16 5l12 9v13a1 1 0 0 1-1 1h-9v-9h-4v9H5a1 1 0 0 1-1-1z" fill="#c9524f"/>`,
  utilities: `<path d="M18 2 6 18h7l-3 12 14-17h-8z" fill="#f2c14e"/>`,
  wages: `<circle cx="16" cy="10" r="5" fill="#8ed08a"/>
    <path d="M6 28c0-6 4-10 10-10s10 4 10 10z" fill="#5aa856"/>`,
  guard: `<path d="M16 2 5 7v9c0 8 5 12 11 14 6-2 11-6 11-14V7z" fill="#4da3ff"/>
    <path d="M12 16l3 3 6-6" stroke="#0f1420" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,
  theft: `<path d="M16 4 6 12v14h20V12z" fill="#6b4229"/>
    <path d="M11 12a5 5 0 0 1 10 0" stroke="#c9524f" stroke-width="2.4" fill="none"/>
    <path d="M13 18l6 6M19 18l-6 6" stroke="#c9524f" stroke-width="2.4" stroke-linecap="round"/>`,
  clock: `<circle cx="16" cy="16" r="12" fill="none" stroke="#4da3ff" stroke-width="2.4"/>
    <path d="M16 8v8l6 4" stroke="#4da3ff" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,
  target: `<circle cx="16" cy="16" r="12" fill="none" stroke="#f2c14e" stroke-width="2.4"/>
    <circle cx="16" cy="16" r="6" fill="none" stroke="#f2c14e" stroke-width="2.4"/>
    <circle cx="16" cy="16" r="2" fill="#f2c14e"/>`,
  box: `<path d="M4 10 16 4l12 6v12l-12 6-12-6z" fill="#c9a35f"/>
    <path d="M4 10l12 6 12-6M16 16v12" stroke="#8a6f42" stroke-width="1.8" fill="none"/>`,
  cart: `<circle cx="12" cy="26" r="2.6" fill="#4da3ff"/><circle cx="23" cy="26" r="2.6" fill="#4da3ff"/>
    <path d="M3 6h4l4 14h15l3-10H9" stroke="#4da3ff" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,
  coin: `<circle cx="16" cy="16" r="12" fill="#f2c14e"/>
    <path d="M16 9v14M12 13h6a3 3 0 0 1 0 6h-5a3 3 0 0 0 0 6h6" stroke="#a3762a" stroke-width="2" fill="none"/>`,
  // --- metric card icons ---
  chart: `<path d="M5 27V13M13 27V6M21 27v-9M29 27v-5" stroke="#4da3ff" stroke-width="3" stroke-linecap="round"/>`,
  trend: `<path d="M4 23l8-8 6 5 10-12" stroke="#8ed08a" stroke-width="2.8" fill="none" stroke-linecap="round"/>
    <path d="M22 8h6v6" stroke="#8ed08a" stroke-width="2.8" fill="none" stroke-linecap="round"/>`,
  store: `<path d="M4 12h24v15a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z" fill="#c9d4de"/>
    <path d="M3 12 6 5h20l3 7z" fill="#4da3ff"/>
    <path d="M13 28v-9h6v9" fill="#6b7a90"/>`,
  wallet: `<rect x="4" y="9" width="24" height="17" rx="3" fill="#8ed08a"/>
    <path d="M4 14h24" stroke="#5aa856" stroke-width="2"/>
    <circle cx="22" cy="20" r="2.2" fill="#2f6b34"/>`,
  users: `<circle cx="12" cy="11" r="5" fill="#4da3ff"/>
    <path d="M3 27c0-5 4-8 9-8s9 3 9 8z" fill="#2f7fc4"/>
    <circle cx="23" cy="12" r="4" fill="#8ed08a"/>
    <path d="M18 27c0-4 2-7 5-7s6 3 6 7z" fill="#5aa856"/>`,
  rocket: `<path d="M16 3c5 4 8 10 8 16l-4 4h-8l-4-4c0-6 3-12 8-16z" fill="#e86a8f"/>
    <circle cx="16" cy="13" r="3" fill="#fff"/>
    <path d="M12 25l-3 5 5-2M20 25l3 5-5-2" fill="#f2c14e"/>`,
  check: `<circle cx="16" cy="16" r="13" fill="#8ed08a"/>
    <path d="M10 16l4 5 8-9" stroke="#1f4a20" stroke-width="3" fill="none" stroke-linecap="round"/>`,
  cross: `<circle cx="16" cy="16" r="13" fill="#e07a76"/>
    <path d="M11 11l10 10M21 11l-10 10" stroke="#4a1f1f" stroke-width="3" fill="none" stroke-linecap="round"/>`,
  circle: `<circle cx="16" cy="16" r="12" fill="none" stroke="#7a8ba3" stroke-width="2.6"/>`,
  alert: `<path d="M16 4 30 28H2z" fill="#f2c14e"/>
    <path d="M16 12v8" stroke="#2a3245" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="16" cy="24" r="1.8" fill="#2a3245"/>`,
  info: `<circle cx="16" cy="16" r="13" fill="#4da3ff"/>
    <path d="M16 14v9" stroke="#0f1420" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="16" cy="9.5" r="1.8" fill="#0f1420"/>`,
  doc: `<path d="M7 3h13l6 6v20a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" fill="#eef3f8"/>
    <path d="M20 3v6h6" fill="#c9d4de"/>
    <path d="M10 16h12M10 21h12M10 11h5" stroke="#7a8ba3" stroke-width="1.8" stroke-linecap="round"/>`,
  trophy: `<path d="M9 5h14v8a7 7 0 0 1-14 0z" fill="#f2c14e"/>
    <path d="M9 7H5v3a5 5 0 0 0 5 5M23 7h4v3a5 5 0 0 1-5 5" fill="none" stroke="#c99a2e" stroke-width="2"/>
    <path d="M14 20h4v5h-4zM10 25h12v3H10z" fill="#c99a2e"/>`,
  medal: `<circle cx="16" cy="20" r="9" fill="#f2c14e"/>
    <path d="M11 3l3 9M21 3l-3 9" stroke="#c9524f" stroke-width="3" stroke-linecap="round"/>
    <path d="M16 16l1.6 3.4 3.4.4-2.5 2.4.6 3.4-3.1-1.7-3.1 1.7.6-3.4-2.5-2.4 3.4-.4z" fill="#a3762a"/>`,
  star: `<path d="M16 3l4 9 10 1-7.5 6.6L25 29l-9-5-9 5 2.5-9.4L2 13l10-1z" fill="#f2c14e"/>`,
  trash: `<path d="M7 9h18l-1.6 19a2 2 0 0 1-2 2H10.6a2 2 0 0 1-2-2z" fill="#c9524f"/>
    <path d="M4 9h24M12 9V5h8v4" stroke="#9c3f2e" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
  refresh: `<path d="M27 12A12 12 0 1 0 28 19" stroke="#4da3ff" stroke-width="2.8" fill="none" stroke-linecap="round"/>
    <path d="M28 4v9h-9" stroke="#4da3ff" stroke-width="2.8" fill="none" stroke-linecap="round"/>`,
  gear: `<path d="M16 11a5 5 0 1 0 0 10 5 5 0 0 0 0-10z" fill="#7a8ba3"/>
    <path d="M16 2v5M16 25v5M2 16h5M25 16h5M6 6l3.5 3.5M22.5 22.5 26 26M26 6l-3.5 3.5M9.5 22.5 6 26"
      stroke="#7a8ba3" stroke-width="2.6" stroke-linecap="round"/>`,
  book: `<path d="M4 5h10a4 4 0 0 1 4 4v18a4 4 0 0 0-4-3H4z" fill="#4da3ff"/>
    <path d="M28 5H18a4 4 0 0 0-4 4v18a4 4 0 0 1 4-3h10z" fill="#2f7fc4"/>`,
  scale: `<path d="M16 4v24M8 28h16" stroke="#c9d4de" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M4 10h24" stroke="#c9d4de" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M4 10 1 18h6zM28 10l-3 8h6z" fill="#f2c14e"/>`,
  play: `<circle cx="16" cy="16" r="13" fill="#8ed08a"/>
    <path d="M13 10l10 6-10 6z" fill="#1f4a20"/>`,
  pause: `<rect x="9" y="8" width="5" height="16" rx="1.5" fill="#f2c14e"/>
    <rect x="18" y="8" width="5" height="16" rx="1.5" fill="#f2c14e"/>`,
  robot: `<rect x="7" y="11" width="18" height="15" rx="4" fill="#7fb3e8"/>
    <path d="M16 5v6" stroke="#7fb3e8" stroke-width="2.4"/><circle cx="16" cy="4" r="2.4" fill="#f2c14e"/>
    <circle cx="12.5" cy="18" r="2" fill="#1f3d5c"/><circle cx="19.5" cy="18" r="2" fill="#1f3d5c"/>
    <path d="M12 23h8" stroke="#1f3d5c" stroke-width="2" stroke-linecap="round"/>`,
  brain: `<path d="M12 6a5 5 0 0 0-5 5 4 4 0 0 0-2 7 5 5 0 0 0 4 7 4 4 0 0 0 7-1V8a4 4 0 0 0-4-2z" fill="#a78bfa"/>
    <path d="M20 6a5 5 0 0 1 5 5 4 4 0 0 1 2 7 5 5 0 0 1-4 7 4 4 0 0 1-7-1V8a4 4 0 0 1 4-2z" fill="#7c5fd3"/>`,
  menu: `<path d="M5 9h22M5 16h22M5 23h22" stroke="#c9d4de" stroke-width="3" stroke-linecap="round"/>`,
  plus: `<path d="M16 6v20M6 16h20" stroke="#8ed08a" stroke-width="3.4" stroke-linecap="round"/>`,
  minus: `<path d="M6 16h20" stroke="#e07a76" stroke-width="3.4" stroke-linecap="round"/>`,
  close: `<path d="M8 8l16 16M24 8L8 24" stroke="#c9524f" stroke-width="3.2" stroke-linecap="round"/>`,
  heart: `<path d="M16 28S3 20 3 12.5A6.5 6.5 0 0 1 16 9a6.5 6.5 0 0 1 13 3.5C29 20 16 28 16 28z" fill="#e86a8f"/>`,
  seller: `<circle cx="16" cy="10" r="5.5" fill="#e8c39e"/>
    <path d="M9 8c1-4 13-4 14 0z" fill="#4da3ff"/>
    <path d="M6 29c0-6 4-10 10-10s10 4 10 10z" fill="#4da3ff"/>
    <path d="M13 22h6v7h-6z" fill="#eef3f8"/>`,
  buyer: `<circle cx="16" cy="10" r="5.5" fill="#e8c39e"/>
    <path d="M9 7h14l1 3H8z" fill="#8a6f42"/>
    <path d="M6 29c0-6 4-10 10-10s10 4 10 10z" fill="#c9a35f"/>
    <path d="M20 20h8v8h-8z" fill="#8a6f42"/>`,
  fine: `<path d="M16 4 30 28H2z" fill="#c9524f"/>
    <path d="M16 12v8" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="16" cy="24" r="1.8" fill="#fff"/>`,
};

export function iconSvg(name: string): string {
  return wrap(ICON_ART[name] ?? ICON_ART.box);
}