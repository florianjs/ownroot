/** Messages for the `?error=` codes the GitHub callback sends back (fixed list: the query is never shown as is). */
const MESSAGES: Record<string, string> = {
  'github-denied': 'You cancelled on GitHub. Nothing changed.',
  'github-expired': 'This GitHub sign-in expired or was started in another tab. Try again.',
  'github-off': 'GitHub sign-in is not set up on this server.',
  'github-not-allowed': 'This GitHub account is not allowed to manage this server.',
  'github-credentials': 'GitHub refused the client ID or secret. Check them in your GitHub OAuth App.',
  'github-callback': 'The callback URL in your GitHub OAuth App does not match the one shown here.',
  'github-unreachable': 'GitHub could not be reached. Try again.',
  'github-failed': 'GitHub did not confirm the sign-in. Try again.',
}

export function githubErrorMessage(code: unknown): string {
  return typeof code === 'string' ? MESSAGES[code] ?? '' : ''
}
