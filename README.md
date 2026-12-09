## PrevueMD - A real-time Markdown editor built with Vue 3

This was the first app I built after learning Vue; from ideation and design to development and cloud deployment. <br>
I did not like the markdown editor on GitHub, so I decided to build my own.

> [Try it out!](https://md.wazeer.dev/)

> [Learn about the development process.](https://wazeer.dev/blog/learning-vue/)

## Status

![Version](https://img.shields.io/github/package-json/v/wazeerc/prevuemd?style=social)
[![Coverage Status](https://coveralls.io/repos/github/wazeerc/PrevueMD/badge.svg?branch=main)](https://coveralls.io/github/wazeerc/PrevueMD?branch=main) \
[![CI/CD: Test and Deploy to GCP](https://github.com/wazeerc/PrevueMD/actions/workflows/ci-cd.yml/badge.svg)](https://github.com/wazeerc/PrevueMD/actions/workflows/ci-cd.yml)
[![Dependabot Updates](https://github.com/wazeerc/PrevueMD/actions/workflows/dependabot/dependabot-updates/badge.svg)](https://github.com/wazeerc/PrevueMD/actions/workflows/dependabot/dependabot-updates)

## Features

- 🚀 Real-time preview as you type
- 💾 Export to markdown file
- ☁️ Import existing markdown files
- 📋 Copy to clipboard functionality
- 🖥️ Fullscreen preview with selectable font options
- 🔐 Secure encrypted share links with expiry and optional passwords (no database)

## Usage

1. Begin writing markdown in the editor.
2. See the live preview as you type.
3. Copy or download your code.
4. Share an encrypted, expiring link — nothing is uploaded to a server.

## Secure sharing (no database)

PrevueMD can turn the current file into a self-contained, encrypted share link. Nothing is uploaded, and no database or backend is involved.

- The file is compressed with `deflate-raw` and encrypted in the browser with AES-256-GCM.
- Everything lives in the URL fragment (`#/share/…`). Browsers never send fragments to a server, so the content stays client-side.
- The expiry timestamp is inside the encrypted, authenticated payload. PrevueMD refuses to open a link after it expires.
- An optional password derives the encryption key with PBKDF2-SHA-256, so link holders also need the password.
- Shared files render through the same sanitized Markdown pipeline, with unsafe URLs removed and remote images blocked until the reader opts in.
- Readers can copy the Markdown or continue editing the file without asking the sender for a file. While a shared file is open in the editor, neither the import nor subsequent edits are written to the local draft cache, and any existing draft is left untouched. Remote images in the file load in the editor preview.

Limitations of a database-free design:

- Expiry is enforced by the app, not by a server. Someone who already saved the content keeps it.
- Passwordless links embed the decryption key, so a determined recipient can decrypt the file and create a new link (for example with a later expiry). Expiry discourages casual re-sharing; it is not enforcement.
- Password-protected links can be attacked offline. The 8-character minimum is not a guarantee — use a strong, unique password.
- Links cannot be revoked or edited after they are generated.
- Long files produce long URLs; very long links may be truncated by some chat or email clients.
- While a shared file is open in the editor, changes are kept in memory only: reloading discards them unless the reader starts a new file or resets the editor (the app warns before leaving).
- Web Crypto requires a secure context (HTTPS or `localhost`).

Because the entire file is contained in the link, treat share links like passwords.

## Local Development Setup

1. **Prerequisites**
   - [Node.js](https://nodejs.org/en/download) `^20.19.0 || >=22.12.0`
   - [pnpm](https://pnpm.io/installation) package manager

2. **Installation**
```
git clone https://github.com/wazeerc/PrevueMD.git
cd PrevueMD
pnpm install
```

3. **Development**
```
pnpm dev                             # Start development server
pnpm test:unit && pnpm test:e2e      # Run tests
pnpm build                           # Build for production
```

4. Access the development server at `http://localhost:5173`

## Built With

- [Playwright](https://playwright.dev/) - E2E testing
- [Remark](https://remark.js.org/) - Plugins
- [Tailwind CSS](https://tailwindcss.com/) - For styling
- [Unified](https://unifiedjs.com/) - For markdown processing
- [Vite](https://vitejs.dev/) - Build tool and dev server
- [Vitest](https://vitest.dev/) - Unit testing
- [Vue 3](https://vuejs.org/) - Progressive JavaScript Framework
- [Vue Toastification](https://github.com/Maronato/vue-toastification) - Toast notifications

## Contributing

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## Acknowledgements

- Icons by [Feather Icons](https://feathericons.com/) & [Vijay](https://3dicons.co/)
