---
title: SWE Factory
summary: "Eight AI agents take an app idea from spec to tested release. You approve the spec, and they do the rest."
metaDescription: "A software factory of eight AI agents (PM, architect, designer, two engineers, QA, reviewer, release) that turns an app idea into a tested, downloadable app."
context: c0mpiled-15 hackathon, Shibuya · with Lois Leung
period: December 2026
stack: [TypeScript, Node.js, Codex, Claude Agent SDK, Playwright, Git worktrees, Cloudflare Workers]
repo: https://github.com/amirassyl/swe-factory
image: /projects/swe-factory.jpg
imageAlt: "Scramble dashboard: a pixel-art office where eight agents sit at labelled desks, with a progress bar from Instructions to Launch"
order: 2
featured: true
---

Built with [Lois Leung](https://www.linkedin.com/in/leung-ching-hei-lois/) at the c0mpiled-15 hackathon in Shibuya, where the brief was to build an AI "software factory" and use it to make a real product.

## The problem

Ask one coding agent for an app and it will write one, then tell you it works. It grades its own homework. On anything bigger than a script, it drifts from what you asked, breaks an earlier feature while adding a new one, and says "done" when it isn't.

Real software teams solve this by splitting the work. The person who writes the code is not the person who decides it's finished. SWE Factory gives agents the same structure.

## Why not just one agent?

A single agent can plan, code and test, but it checks its work against its own understanding. If it misread the request, its tests share the mistake and everything passes.

In SWE Factory no agent can declare the job done. The engine decides, from things it can check itself: an approved spec, the files that were promised, and checks that actually ran and passed.

## How it works

1. **PM** writes the spec: numbered behaviours you can observe, plus any assumptions that would change the product. You approve it or send it back.
2. **Architect and designer** work in parallel. The architect splits the app into two to six features that don't share files, each with its own tests. The designer writes the layout, mobile and empty states.
3. **Two engineers** build features at the same time, each in its own Git worktree. The engine merges their work one at a time.
4. **QA** writes hidden checks the engineers can't read, then runs everything in a real browser. Every failure becomes a repair ticket.
5. **Reviewer and designer** read the code for bugs and security problems and use the app on desktop and mobile. **Release** reruns every check before shipping.

The Scramble dashboard shows all eight agents at their desks in a pixel-art office, with live handoffs and a preview of the app as it's built.

## Design choices

- **The engine decides when work is done, not the agents.** An agent saying "finished" counts for nothing. Approvals, files and passing checks are what move the work forward.
- **Hidden checks.** QA writes its tests from the spec, and the engineers' file tools can't open them. They can't write code that just passes the test. They have to build what was asked.
- **You approve the spec first.** Two engineers building against a vague spec waste twice the work. Catching the misunderstanding at the start is the cheapest fix.
- **Least privilege.** Each role gets only the actions it needs. Model sessions run read-only and offline, and the host code carries out every change, so one bad decision can't reach further than its task.
- **Repairs can't break what already works.** A fix that makes a passing check fail is rejected, even if it fixes the bug it was meant for.

## Results

- **Counter** shipped unattended after spec approval: 6/6 feature checks, 8/8 hidden checks.
- **Notes** shipped with supervised recovery: 11/11 feature checks, 7/7 hidden checks.
- The public version takes ideas from visitors and runs them on an isolated VM. Every build ends with a ZIP you can download.
- [AI Government](/projects/ai-government/) uses it to build custom helpers on request.

## What I learned

Most of the work went into the engine, not the prompts. Each early failure, such as an agent stalling, a repair that was too broad, or a check that tested less than it claimed, turned into a rule the engine now enforces.

## Limits

Small, offline browser apps only. A misreading shared by the whole team can still pass QA, because the QA agent reads the same spec.
