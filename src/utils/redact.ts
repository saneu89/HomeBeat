/**
 * Entfernt das YouTube-Sicherheits-Token aus Fehlertexten, bevor sie angezeigt, gespeichert oder geteilt werden:
 * als `pot=` in einer Adresse (auch aus Meldungen des Players) und aus Texten älterer Fassungen („PO-Token 116 Zeichen: …“).
 */
export const withoutToken = (text: string): string =>
  text.replace(/\b(pot=|po_?token["']?\s*[:=]\s*["']?)[\w%+/=.-]+/gi, '$1…').replace(/(PO-Token \d+ Zeichen): [\w%+/=-]+/g, '$1');
