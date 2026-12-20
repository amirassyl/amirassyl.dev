import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const projects = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/projects' }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),
    // Shorter text for the meta description when the summary runs past ~160 characters.
    metaDescription: z.string().max(160).optional(),
    context: z.string(),
    period: z.string(),
    stack: z.array(z.string()),
    repo: z.url().optional(),
    demo: z.url().optional(),
    // Screenshot or figure in public/projects/, shown on the project page and as the hover preview on the home page.
    image: z.string().optional(),
    imageAlt: z.string().optional(),
    // Demo video in public/projects/ with a still to show before it plays. Replaces the image on the project page.
    video: z.string().optional(),
    videoPoster: z.string().optional(),
    order: z.number(),
    featured: z.boolean().default(false),
    // false keeps the page and its markdown but leaves it out of project lists
    // (it is linked from elsewhere instead, e.g. an Experience entry).
    listed: z.boolean().default(true),
  }),
});

const blog = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/blog' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    date: z.coerce.date(),
    tags: z.array(z.string()).default([]),
    draft: z.boolean().default(false),
  }),
});

export const collections = { projects, blog };
