export const COURSE_PAGE_KEY = 'tangent.coursePage';
export type CoursePage = 'map' | 'playlist';

export function readCoursePage(): CoursePage {
  try { return localStorage.getItem(COURSE_PAGE_KEY) === 'playlist' ? 'playlist' : 'map'; }
  catch { return 'map'; }
}
