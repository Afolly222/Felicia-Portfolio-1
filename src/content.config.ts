import { defineCollection, z } from 'astro:content';
import { file } from 'astro/loaders';
import fs from 'node:fs';
import path from 'node:path';

const disciplines = defineCollection({
  loader: file('src/content/disciplines.json'),
  schema: z.object({
    id: z.string(),
    name: z.string(),
    description: z.string().optional().default(''),
    order: z.number().optional().default(99),
    parent: z.string().optional(),
  }),
});

const projects = defineCollection({
  loader: async () => {
    const filePath = path.resolve(process.cwd(), 'src/data/projects.generated.json');
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf8');
    const items = JSON.parse(raw);
    return items.map((item: Record<string, unknown>) => ({
      id: String(item.slug),
      ...item,
    }));
  },
  schema: z.object({
    title: z.string(),
    slug: z.string(),
    discipline: z.string(),
    disciplineName: z.string(),
    year: z.string().optional(),
    role: z.string().optional(),
    tools: z.array(z.string()).default([]),
    description: z.string().default(''),
    writeup: z.array(z.string()).default([]),
    featured: z.boolean().default(false),
    figmaUrl: z.string().nullable().optional().default(null),
    prototypeUrl: z.string().nullable().optional().default(null),
    type: z.enum(['image', 'video', 'folder']),
    images: z.array(z.string()).default([]),
    videos: z.array(z.string()).default([]),
    prototype: z
      .object({
        kind: z.enum(['local', 'embed']),
        src: z.string(),
      })
      .nullable()
      .default(null),
    coverImage: z.string(),
    thumbWidth: z.number(),
    thumbHeight: z.number(),
    thumbRatio: z.number(),
  }),
});

export const collections = { disciplines, projects };