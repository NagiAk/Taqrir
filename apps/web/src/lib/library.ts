import type { Lang, Profession, TemplateDefinition } from "./api";

export type LibraryEntry = {
  id: string;
  title: string;
  description: string | null;
  profession: Profession;
  reportLanguage: Lang;
  author: { name: string; title: string | null; city: string | null } | null;
  basedOn: { id: string; title: string } | null;
  sectionCount: number;
  fieldCount: number;
  copyCount: number;
  publishedAt: string;
  updatedAt: string;
  mine: boolean;
};

export type LibraryEntryDetail = LibraryEntry & {
  definition: TemplateDefinition;
};

export type LibraryStatus = {
  id: string;
  title: string;
  description: string | null;
  showAuthor: boolean;
  publishedAt: string;
  updatedAt: string;
  sourceVersion: number;
  upToDate: boolean;
  copyCount: number;
  live: boolean;
  removedReason: string | null;
} | null;
