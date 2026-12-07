// Für die Selbsttests: Node löst „@/…“ und Importe ohne Endung nicht auf – in der App macht das Metro.
import { registerHooks } from 'node:module';

const src = new URL('../src/', import.meta.url).href;

registerHooks({
  resolve(spec, ctx, next) {
    const target = spec.startsWith('@/') ? src + spec.slice(2) : spec;
    try {
      return next(target, ctx);
    } catch (e) {
      if (/^(\.|file:)/.test(target) && !target.endsWith('.ts')) return next(`${target}.ts`, ctx);
      throw e;
    }
  },
});
