// Everything Pixel Amir is allowed to know, as plain text. Built from the same
// data as the rest of the site, plus the personal lines Amir approved in src/data/pixie.ts. The Worker reads this file and puts it in his system prompt.
import { lately, personal } from '../../data/pixie';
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
    '## Personal',
    ...personal.map((line) => `- ${line}`),
    '',
    `## Lately (as of ${lately.asOf}; if that's more than about a month ago, say it may have changed)`,
    ...lately.lines.map((line) => `- ${line}`),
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
      `Page: /projects/${project.id}`,
      `${project.data.summary} Stack: ${project.data.stack.join(', ')}.${project.data.repo ? ` Code: ${project.data.repo}` : ''}`,
      project.body?.trim() ?? '',
      '',
    ]),
    '## Blog posts',
    ...posts.flatMap((post) => [`### ${post.data.title} (${formatDate(post.data.date)})`, `Page: /blog/${post.id}`, post.body?.trim() ?? '', '']),
  ];
  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
