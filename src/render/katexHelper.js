/**
 * KaTeX rendering helper with safe fallback if CDN is unavailable.
 */

export function renderKaTeXHtml(tex, displayMode = false) {
  const katexLib = typeof window !== 'undefined' ? window.katex : null;
  if (katexLib && typeof katexLib.renderToString === 'function') {
    try {
      return katexLib.renderToString(tex, {
        displayMode,
        throwOnError: false,
        strict: false
      });
    } catch {
      // Fallback below
    }
  }
  const escaped = tex
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<code class="font-mono text-xs text-slate-800">${escaped}</code>`;
}
