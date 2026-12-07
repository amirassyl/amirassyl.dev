---
title: SWE Factory
summary: "Eight AI agents take an app idea from spec to tested release. You approve the spec; they do the rest."
metaDescription: "A software factory of eight AI agents (PM, architect, designer, two engineers, QA, reviewer, release) that turns an app idea into a tested, downloadable app."
context: c0mpiled-15 hackathon, Shibuya · with Lois Leung
period: December 2026
stack: [TypeScript, Node.js, Codex, Claude Agent SDK, Playwright, Git worktrees, Cloudflare Workers]
repo: https://github.com/amirassyl/swe-factory
demo: https://amirassyl.dev/swe-factory/
image: /projects/swe-factory.jpg
imageAlt: "Scramble dashboard: a pixel-art office where eight agents sit at labelled desks, with a progress bar from Instructions to Launch"
order: 1
featured: true
---

Built with [Lois Leung](https://www.linkedin.com/in/leung-ching-hei-lois/) at the c0mpiled-15 hackathon in Shibuya.

## How it works

1. **PM** writes the spec. You approve it or send it back.
2. **Architect and designer** split the app into features with separate files and tests.
3. **Two engineers** build features in parallel, each in its own Git worktree.
4. **QA** writes hidden checks the engineers can't read, then runs everything in Chromium. Failures become repair tickets.
5. **Reviewer and designer** check code and the desktop and mobile UI. **Release** reruns every check before shipping.

The engine, not the agents, decides when work is done: approvals, files, and passing checks.

## Results

- **Counter** shipped unattended after spec approval: 6/6 feature checks, 8/8 hidden checks.
- **Notes** shipped with supervised recovery: 11/11 feature checks, 7/7 hidden checks.
- The public version takes ideas from visitors and runs them on an isolated VM. Every build ends with a ZIP you can download.

## Limits

Small, offline browser apps only. A shared misreading of the spec can still pass QA, because the QA agent reads the same spec.
