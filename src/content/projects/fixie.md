---
title: Fixie
summary: "A tiny companion in your browser that protects your thinking."
metaDescription: "A Chrome extension that pauses chatbot prompts that skip the thinking, suggests a better one, and closes distracting tabs. Main prize at JAPAN BY CHOICE."
context: JAPAN BY CHOICE hackathon, Beppu
period: December 2026
stack: [TypeScript, Chrome Extension, Cloudflare Workers, OpenAI API]
repo: https://github.com/amirassyl/fixie
image: /projects/fixie.jpg
imageAlt: "Fixie's fairy frog sits on a card above a chatbot's message box. The message says \"solve this for me\". The card suggests asking for one hint at a time instead."
video: /projects/fixie-demo.mp4
videoPoster: /projects/fixie-demo.jpg
order: 1
featured: true
---

Won the main prize at JAPAN BY CHOICE: Global Builders Hackathon, held at Ritsumeikan Asia Pacific University on December 19–20, 2026.

## The problem

In [a study of almost 1,000 high school students](https://doi.org/10.1073/pnas.2422633122), the group that practised maths with a standard chatbot did 48% better in practice. When the AI was taken away for the exam, they scored 17% worse than students who never had it. The chatbot did the work, so they skipped the thinking, and nobody noticed until the exam.

The same study tested a second chatbot that gave hints instead of answers. Most of the harm disappeared. So the problem isn't AI. It's how we ask.

## Why not just use study mode?

Chatbots already have a fix: ChatGPT's study mode, Claude's learning mode, Gemini's guided learning. They all share one weakness: you have to choose them. The moment you'd need one is late at night, tired, with homework due, and that is exactly when you type "solve this for me" instead.

Fixie doesn't wait to be chosen. It steps in at the moment of temptation, just before the message is sent, and it works the same way in ChatGPT, Claude and Gemini, in any language. The safe way to ask becomes the default, and the shortcut takes one extra click.

Focus apps don't cover this either. Hundreds of thousands of people already let a cartoon cat block their social media, so people clearly want this kind of help. But a blocker can't help when the thing replacing your thinking is the tool you're working in. You can't block the chatbot, because you need it.

## What it does

- **Prompt coach.** Type "solve this for me" and Fixie pauses the message. It says in one line why, and suggests a version that asks for one hint at a time. Use it, edit it, or send your own anyway.
- **Tab closer.** A small character flies over and closes distracting sites. Each time you come back, it arrives faster, up to 6×, and the page blurs on arrival.
- **Recall questions.** After a tab is closed, a short question about something you worked on earlier opens in its place. Answer from memory, then check the key point. Get it right and the question comes back in 1, 3, 7 and then 21 days: spaced retrieval, one of the best-supported techniques in the science of learning.
- **Three characters.** A dot, a fairy frog and a walking fish.

![The fairy frog flies towards a red close button in the corner of a blurred Instagram page. A label says: Max speed! Fixie believes in you.](../../assets/projects/fixie/closing-instagram.jpg)

![A Fixie review page with the fairy frog at the top. It says Fixie closed Instagram and asks: What are the main steps for solving a quadratic equation using the quadratic formula?](../../assets/projects/fixie/recall-question.jpg)

## Design choices

- **Pause, don't block.** Fixie never refuses to send. A strict blocker gets uninstalled. A helper you can overrule gets kept.
- **Make the good version easy.** The rewrite is already written and one click away, so doing the right thing is less effort than arguing with it.
- **Keep it fun.** The characters aren't decoration. They're the reason someone might leave it on for more than a week.
- **Send as little as possible.** A quick check runs in the browser. Most messages are never sent anywhere. Only paused ones go to the server.

## How it works

- A content script on ChatGPT, Claude and Gemini catches Enter or the Send click before the site does. It ignores Enter while Japanese text is still being composed.
- A local rule check decides if a prompt hands over the thinking ("solve this", "write my essay", "just give me the answer"). Anything else goes through instantly.
- A paused prompt goes to a small Cloudflare Worker, which asks OpenAI for a better version and doesn't store it. The API key never ships in the extension.
- If the server takes longer than 6 seconds or is offline, Fixie falls back to a built-in suggestion, so the coach always answers.
- "Use this" puts the rewrite in through the chat box's own input path, checks that it landed, and only then sends. If anything fails, your original text stays untouched.

## What's next

Fixie is a few days old and hasn't been tested with students yet. The next step is one class for four weeks, to answer two questions: do students keep it on, and do they remember more?

To try it, follow the install steps on the [latest release](https://github.com/amirassyl/fixie/releases/latest). It runs in Chrome on a computer.
