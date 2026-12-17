import { defineCollection, z } from "astro:content";

const posts = defineCollection({
  type: "content",
  schema: z.object({
    title: z.string(),
    published: z.date(),
    updated: z.date().optional(),
    draft: z.boolean().default(false),
    description: z.string().default(""),
    image: z.string().default(""),
    tags: z.array(z.string()).default([]),
    category: z.string().default(""),
    lang: z.string().default(""),
    pinned: z.boolean().default(false),
    series: z.string().default(""),
    seriesOrder: z.number().default(0),
    prerenderAll: z.boolean().default(false),
    archiveCode: z.string().optional(),
    discMotif: z.enum(["orbit", "pcb", "reticle", "hex", "signal", "foc", "seal"]).optional(),
    spineColor: z.string().regex(/^#[\da-f]{6}$/i).optional(),
  }),
});

const spec = defineCollection({
  type: "content",
  schema: z.object({
    title: z.string().optional(),
    published: z.date().optional(),
    updated: z.date().optional(),
    draft: z.boolean().default(false),
  }),
});

const friends = defineCollection({
  type: "data",
  schema: z.object({
    name: z.string(),
    url: z.string().url(),
    avatar: z.string(),
    introduction: z.string(),
    friendsPage: z.string(),
  }),
});

export const collections = { posts, spec, friends };
