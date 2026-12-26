# Contributing to md2docs

Thanks for helping. Problems and ideas go into [issues](https://github.com/moovendhan-v/md2Docs/issues); for a wrong document, add the Markdown and say whether it was Word, PDF or HTML.

## Set it up

Needs Node.js 22 or later.

```bash
npm install
```

```bash
npm run dev
```

## Before you open a pull request

```bash
npm test && npm run build
```

- What is read from Markdown is in `src/lib/parser.ts`. Word, PDF and HTML each write it themselves, so check a new feature in all three.
- A change to what a document can hold also belongs in `public/llms-full.txt`, which AI tools read.

## Pull requests

- One change in each pull request. Say what was wrong or missing, and how you tried your change.
- Add a picture for anything that can be seen, in light and dark.
- For something large, open an issue first, so that no work is lost.
- Leave out secrets, private data, and pictures you may not share.

Your contribution is published under the [MIT licence](LICENSE), like the rest.
