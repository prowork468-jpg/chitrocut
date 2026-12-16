import { AspectRatio, StudioProject } from '../types/studio';

export const DEFAULT_PROJECT_TITLE = 'Untitled Video Project';

/**
 * Creates a completely clean, topic-agnostic blank project ready for any new video.
 */
export function createBlankProject(
  title?: string,
  aspectRatio: AspectRatio = '16:9'
): StudioProject {
  const cleanTitle = title?.trim() || DEFAULT_PROJECT_TITLE;
  return {
    title: cleanTitle,
    aspectRatio,
    audioUrl: null,
    audioName: 'No voiceover',
    audioDuration: 0,
    voiceGapSec: 0.25,
    voiceParts: [],
    atmosphere: {
      vignette: 0.25,
      filmGrain: 0,
      lampGlow: false,
      dustMotes: false,
      embers: false,
      letterbox: false,
      colorGrade: 'original',
    },
    captions: {
      enabled: true,
      preset: 'cinematic',
      position: 'bottom',
      fontSize: 36,
      fontFamily: 'serif',
      wordHighlight: true,
      showSceneNumber: false,
    },
    scenes: [],
  };
}

/**
 * Collects all unique browser object URLs (`blob:...`) currently held by scenes
 * or voiceover parts so they can be revoked cleanly on project reset to free RAM.
 */
export function collectRevokableBlobUrls(project: StudioProject): string[] {
  const urls = new Set<string>();
  for (const scene of project.scenes) {
    if (scene.imageUrl && scene.imageUrl.startsWith('blob:')) {
      urls.add(scene.imageUrl);
    }
  }
  for (const part of project.voiceParts) {
    if (part.url && part.url.startsWith('blob:')) {
      urls.add(part.url);
    }
  }
  if (project.audioUrl && project.audioUrl.startsWith('blob:')) {
    urls.add(project.audioUrl);
  }
  return Array.from(urls);
}

/**
 * Converts a project title into a safe lowercase filename prefix.
 */
export function sanitizeFilenameSlug(title: string): string {
  const ascii = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return ascii || 'chitracut-video';
}
