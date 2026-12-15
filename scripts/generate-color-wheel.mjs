// Erzeugt assets/images/farbrad.webp (Farbton = Winkel ab „3 Uhr“ im Uhrzeigersinn, Sättigung = Abstand zur Mitte).
// Die Umrechnung in der App steht in src/components/settings/ColorSheet.tsx. Aufruf: node scripts/generate-color-wheel.mjs
import sharp from 'sharp';

const SIZE = 440;
const R = SIZE / 2;
const px = Buffer.alloc(SIZE * SIZE * 4);
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const [dx, dy] = [x + 0.5 - R, y + 0.5 - R];
    const dist = Math.hypot(dx, dy);
    const s = Math.min(1, dist / (R - 1));
    const h = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    const f = (n) => {
      const k = (n + h / 60) % 6;
      return Math.round((1 - s * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
    };
    px.set([f(5), f(3), f(1), Math.round(Math.max(0, Math.min(1, R - dist)) * 255)], (y * SIZE + x) * 4);
  }
}
await sharp(px, { raw: { width: SIZE, height: SIZE, channels: 4 } }).webp({ quality: 90 }).toFile('assets/images/farbrad.webp');
