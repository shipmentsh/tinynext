# Security

Report a vulnerability privately through GitHub's [security advisories](https://github.com/app-foundation/tinynext/security/advisories/new) for this repository, not in a public issue.

What counts most:

- One visitor's data in another's page, or in a page or file the build made.
- Text that becomes code in a page: in the HTML, the styles, the scripts or what client components are sent.
- A server action that another site can call, or a call with more than what its page sends.
- Images from sites that aren't in `remotePatterns`, or requests to what only the Worker reaches.
- Server code or secrets in what the browser gets.
