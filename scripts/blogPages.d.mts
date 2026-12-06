import type { SeoRoute } from './seoPages.mjs';
export const BLOG_META: { title: string; h1: string; description: string };
export function blogDate(iso: string): string;
export function blogPath(slug: string): string;
export function buildBlogRoutes(posts: unknown[], ctx: { siteUrl: string; courses?: unknown[]; institutions?: unknown[] }): SeoRoute[];
