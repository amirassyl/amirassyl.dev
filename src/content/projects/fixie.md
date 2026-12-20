---
title: Fixie
summary: "A tiny companion in your browser that protects your thinking."
metaDescription: "A Chrome extension that pauses chatbot prompts that skip the thinking, suggests a better one, and closes distracting tabs. Main prize at JAPAN BY CHOICE."
context: JAPAN BY CHOICE hackathon, Beppu
period: December 2026
stack: [TypeScript, Chrome Extension, Cloudflare Workers, OpenAI API]
repo: https://github.com/amirassyl/fixie
image: /projects/fixie.jpg
imageAlt: "Fixie's fairy frog sits on a card above a chatbot's message box. The message says \"solve this for me\"; the card suggests asking for one hint at a time instead."
video: /projects/fixie-demo.mp4
videoPoster: /projects/fixie-demo.jpg
order: 1
featured: true
---

Won the main prize at JAPAN BY CHOICE: Global Builders Hackathon, held at Ritsumeikan Asia Pacific University on December 19–20, 2026.

## Why

In [a study of almost 1,000 high school students](https://doi.org/10.1073/pnas.2422633122), the group practising with a standard chatbot did 48% better in practice, then 17% worse than students who never had AI once it was taken away. A chatbot built to give hints removed most of that harm. So Fixie changes how you ask.

## What it does

- **Prompt coach.** Type "solve this for me" into ChatGPT, Claude or Gemini and Fixie pauses it, then suggests a version that asks for hints. Use it, edit it, or send your own anyway.
- **Tab closer.** A small character walks over and closes distracting sites, faster each time you come back.
- **Recall questions.** After closing a tab, Fixie asks about something you worked on earlier, and brings it back days later.
- **Three characters.** A dot, a fairy frog and a walking fish.

![The fairy frog flies towards a red close button in the corner of a blurred Instagram page. A label says: Max speed! Fixie believes in you.](../../assets/projects/fixie/closing-instagram.jpg)

![A Fixie review page with the fairy frog at the top. It says Fixie closed Instagram and asks: What are the main steps for solving a quadratic equation using the quadratic formula?](../../assets/projects/fixie/recall-question.jpg)

To try it, follow the install steps on the [latest release](https://github.com/amirassyl/fixie/releases/latest). It runs in Chrome on a computer.

## How it works

A quick check in the browser decides whether a prompt hands over the thinking. Only paused prompts go to a small Cloudflare Worker, which asks OpenAI for a better version and doesn't store them. If the server is slow or offline, Fixie uses a built-in suggestion.

## Limits

It hasn't been tested with students yet. The next step is a four-week trial with one class.
