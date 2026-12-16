import { createHash } from 'node:crypto'

/**
 * Content-Security-Policy of the dashboard page: files from this server only,
 * which also makes the browser enforce "no third-party request". Inline
 * scripts run only when they are the ones the server just rendered, matched
 * by hash, so an injected script stays inert.
 */

/** Inline scripts of a page: no `src`, and not plain data (`application/json`), which browsers never run. */
const INLINE_SCRIPT = /<script(?![^>]*\ssrc=)(?![^>]*type="application\/json")[^>]*>([\s\S]*?)<\/script>/g

export function inlineScriptHashes(html: string): string[] {
  const hashes = [...html.matchAll(INLINE_SCRIPT)].map(match => createHash('sha256').update(match[1] ?? '').digest('base64'))
  return [...new Set(hashes)]
}

export function pagePolicy(html: string): string {
  return [
    'default-src \'self\'',
    ['script-src \'self\'', ...inlineScriptHashes(html).map(hash => `'sha256-${hash}'`)].join(' '),
    'img-src \'self\' data:',
    'object-src \'none\'',
    'base-uri \'none\'',
    'frame-ancestors \'none\'',
    // The setup wizard posts a form to GitHub to create the sign-in app.
    'form-action \'self\' https://github.com',
  ].join('; ')
}
