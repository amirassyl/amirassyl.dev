// Everything Pixel Amir is allowed to know, as plain text. Built from the same
// data as the rest of the site. His tastes and stories are
// kept in the private D1 table (scripts/pixie-facts.mjs). Only the Worker can read this file:
// worker/index.ts answers 404 to everyone else. The Worker reads this file and puts it in his system prompt.
import { site, experience, education, skills } from '../../data/site';
import { formatDate, getPosts, getProjects } from '../../lib/content';

export async function GET() {
  const projects = await getProjects();
  const posts = await getPosts();
  const lines = [
    `Name: ${site.name} (goes by Amir; the site uses just "${site.shortName}").`,
    `About: ${site.description}`,
    `Where: ${site.location}. Minerva students move to a different country every year; this year it's Japan.`,
    `Looking for: ${site.status}. Anywhere in the US works.`,
    `Contact: email ${site.email}, LinkedIn ${site.links.linkedin}, GitHub ${site.links.github}.`,
    '',
    '## Experience',
    ...experience.map((role) => `- ${role.role}, ${role.org} (${role.period}): ${role.points.join(' ')}`),
    '',
    '## Education',
    ...education.map((item) => `- ${item.org}, ${item.detail} (${item.period}). ${item.points.join(' ')}`),
    '',
    '## Skills',
    ...skills.map((group) => `- ${group.group}: ${group.items.join(', ')}`),
    '',
    '## Projects',
    ...projects.flatMap((project) => [
      `### ${project.data.title} (${project.data.context}, ${project.data.period})`,
      `Page: /projects/${project.id}${project.data.video ? ' (has a demo video)' : ''}`,
      `${project.data.summary} Stack: ${project.data.stack.join(', ')}.${project.data.repo ? ` Code: ${project.data.repo}` : ''}`,
      project.body?.trim() ?? '',
      '',
    ]),
    '## Blog posts',
    ...posts.flatMap((post) => [`### ${post.data.title} (${formatDate(post.data.date)})`, `Page: /blog/${post.id}`, post.body?.trim() ?? '', '']),
  ];
  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
